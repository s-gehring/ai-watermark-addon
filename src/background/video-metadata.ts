import type { MetadataReason } from '../shared/messages';
import { detectAiMetadata } from './metadata';

const WINDOW = 64 * 1024;
const MAX_REQUESTS = 8;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_BOXES = 64;
const TIMEOUT_MS = 10_000;
const LABEL_BOXES = new Set(['uuid', 'meta', 'udta']);

export type RangeLoader = (start: number, length: number) => Promise<Uint8Array | null>;

async function readUpTo(body: ReadableStream<Uint8Array>, length: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(length);
  const reader = body.getReader();
  let filled = 0;
  while (filled < length) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = value.subarray(0, length - filled);
    bytes.set(part, filled);
    filled += part.length;
  }
  void reader.cancel().catch(() => {});
  return bytes.subarray(0, filled);
}

export function rangeLoader(url: string): RangeLoader {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  return async (start, length) => {
    const res = await fetch(url, { credentials: 'include', headers: { Range: `bytes=${start}-${start + length - 1}` }, signal });
    const usable = res.status === 206 || (res.status === 200 && start === 0);
    if (usable && res.body) return readUpTo(res.body, length);
    void res.body?.cancel();
    if (!res.ok && res.status !== 416) throw new Error(`HTTP ${res.status}`);
    return null;
  };
}

function windowed(load: RangeLoader): RangeLoader {
  let start = 0;
  let bytes: Uint8Array = new Uint8Array();
  let end = Infinity;
  let requests = 0;
  let loaded = 0;
  return async (at, length) => {
    if (at >= end) return null;
    if (at < start || Math.min(at + length, end) > start + bytes.length) {
      const size = Math.max(length, WINDOW);
      if (requests >= MAX_REQUESTS || loaded + size > MAX_BYTES) return null;
      requests++;
      const next = await load(at, size);
      if (!next) return null;
      loaded += next.length;
      [start, bytes] = [at, next];
      if (next.length < size) end = at + next.length;
    }
    return bytes.subarray(at - start, at - start + length);
  };
}

interface Box {
  type: string;
  header: number;
  size: number;
}

function boxAt(head: Uint8Array): Box | null {
  if (head.length < 8) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const type = String.fromCharCode(...head.subarray(4, 8));
  const size = view.getUint32(0);
  if (size === 1) return head.length < 16 ? null : { type, header: 16, size: Number(view.getBigUint64(8)) };
  return { type, header: 8, size: size === 0 ? Infinity : size };
}

async function* labelBoxes(read: RangeLoader): AsyncGenerator<Uint8Array> {
  const ends = [Infinity];
  let at = 0;
  for (let boxes = 0; boxes < MAX_BOXES; boxes++) {
    while (ends.length > 1 && at >= ends.at(-1)!) ends.pop();
    const head = await read(at, 16);
    const box = head && boxAt(head);
    if (!box || box.size < box.header || box.type === 'moof' || (at === 0 && box.type !== 'ftyp')) return;
    if (box.type === 'moov') {
      ends.push(at + box.size);
      at += box.header;
      continue;
    }
    if (LABEL_BOXES.has(box.type) && box.size <= MAX_BYTES) {
      const bytes = await read(at, box.size);
      if (bytes) yield bytes;
    }
    at += box.size;
  }
}

export async function aiLabelOfVideo(load: RangeLoader): Promise<MetadataReason | null> {
  for await (const bytes of labelBoxes(windowed(load))) {
    const reason = detectAiMetadata(bytes);
    if (reason) return reason;
  }
  return null;
}
