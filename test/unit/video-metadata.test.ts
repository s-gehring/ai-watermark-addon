import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiLabelOfVideo, rangeLoader, type RangeLoader } from '../../src/background/video-metadata';

const C2PA_UUID = '\xd8\xfe\xc3\xd6\x1b\x0e\x48\x3c\x92\x97\x58\x28\x87\x7e\xc4\x81';
const AI_MANIFEST = `${C2PA_UUID}jumbc2pa.actions digitalSourceType http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia`;
const AIGC_LABEL = 'mdtacom.AIGC{"Label":"1","ContentProducer":"kling"}';

const latin1 = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

function concat(...parts: Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

function box(type: string, payload: Uint8Array | string = '', size?: number): Uint8Array {
  const body = typeof payload === 'string' ? latin1(payload) : payload;
  const header = new Uint8Array(8);
  new DataView(header.buffer).setUint32(0, size ?? 8 + body.length);
  header.set(latin1(type), 4);
  return concat(header, body);
}

function wideBox(type: string, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array(16);
  const view = new DataView(header.buffer);
  view.setUint32(0, 1);
  header.set(latin1(type), 4);
  view.setBigUint64(8, BigInt(16 + payload.length));
  return concat(header, payload);
}

const FTYP = box('ftyp', 'isom\x00\x00\x02\x00isomiso2avc1mp41');
const media = (megabytes: number) => new Uint8Array(megabytes * 1024 * 1024);

function serve(file: Uint8Array): { load: RangeLoader; requests: [start: number, length: number][] } {
  const requests: [number, number][] = [];
  const load: RangeLoader = async (start, length) => {
    requests.push([start, length]);
    return start < file.length ? file.slice(start, start + length) : null;
  };
  return { load, requests };
}

describe('aiLabelOfVideo', () => {
  it('finds a C2PA manifest in front of the media data with one small request', async () => {
    const { load, requests } = serve(concat(FTYP, box('uuid', AI_MANIFEST), box('moov'), box('mdat', media(5))));
    expect(await aiLabelOfVideo(load)).toBe('ai-generated');
    expect(requests).toEqual([[0, 65536]]);
  });

  it('finds the Chinese AIGC label behind the media data without loading the media data', async () => {
    const moov = box('moov', concat(box('mvhd', 'x'.repeat(100)), box('trak', 'y'.repeat(2000)), box('udta', box('meta', AIGC_LABEL))));
    const front = concat(FTYP, box('free'), box('mdat', media(5)));
    const { load, requests } = serve(concat(front, moov));
    expect(await aiLabelOfVideo(load)).toBe('aigc-label');
    expect(requests).toEqual([
      [0, 65536],
      [front.length, 65536],
    ]);
  });

  it('follows 64-bit box sizes', async () => {
    const { load } = serve(concat(FTYP, wideBox('mdat', media(1)), box('uuid', AI_MANIFEST)));
    expect(await aiLabelOfVideo(load)).toBe('ai-generated');
  });

  it('reads a manifest that is larger than one request', async () => {
    const { load } = serve(concat(FTYP, box('uuid', `${C2PA_UUID}${'\x00'.repeat(200_000)}${AI_MANIFEST}`), box('mdat', media(1))));
    expect(await aiLabelOfVideo(load)).toBe('ai-generated');
  });

  it('reports nothing for a video without an AI label and asks for nothing behind its end', async () => {
    const { load, requests } = serve(concat(FTYP, box('mdat', media(1)), box('moov', box('udta', 'Lavf62.12.102'))));
    expect(await aiLabelOfVideo(load)).toBeNull();
    expect(requests).toHaveLength(2);
  });

  it('ignores label text in the media data and the tracks', async () => {
    const { load } = serve(concat(FTYP, box('moov', box('trak', AI_MANIFEST)), box('mdat', AI_MANIFEST)));
    expect(await aiLabelOfVideo(load)).toBeNull();
  });

  it('stops at the first fragment of a stream', async () => {
    const { load, requests } = serve(concat(FTYP, box('moov'), box('moof'), box('mdat', media(1)), box('moof'), box('mdat', media(1))));
    expect(await aiLabelOfVideo(load)).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it('gives up on other formats and broken files after one request', async () => {
    for (const file of [latin1(`\x1aE\xdf\xa3webm ${AI_MANIFEST}`), latin1('#EXTM3U\n#EXT-X-VERSION:3'), concat(FTYP, box('free', '', 3)), concat(FTYP, box('mdat', '', 0)), new Uint8Array(4)]) {
      const { load, requests } = serve(file);
      expect(await aiLabelOfVideo(load)).toBeNull();
      expect(requests).toHaveLength(1);
    }
  });

  it('limits the requests for files with many boxes far apart', async () => {
    const { load, requests } = serve(concat(FTYP, ...Array.from({ length: 20 }, () => box('mdat', new Uint8Array(100_000)))));
    expect(await aiLabelOfVideo(load)).toBeNull();
    expect(requests).toHaveLength(8);
  });
});

describe('rangeLoader', () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (status: number, bytes: Uint8Array) => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(bytes.slice(), { status }));
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };

  it('asks for the wanted bytes only', async () => {
    const fetched = respond(206, latin1('abcd'));
    expect(await rangeLoader('https://a.test/v.mp4')(100, 4)).toEqual(latin1('abcd'));
    expect(fetched.mock.calls[0][1].headers).toEqual({ Range: 'bytes=100-103' });
  });

  it('reads the start of a file from a server that ignores ranges, but nothing further in', async () => {
    respond(200, latin1('abcdefgh'));
    expect(await rangeLoader('https://a.test/v.mp4')(0, 4)).toEqual(latin1('abcd'));
    expect(await rangeLoader('https://a.test/v.mp4')(4, 4)).toBeNull();
  });

  it('tells a failed request apart from the end of the file', async () => {
    respond(416, new Uint8Array());
    expect(await rangeLoader('https://a.test/v.mp4')(100, 4)).toBeNull();
    respond(403, new Uint8Array());
    await expect(rangeLoader('https://a.test/v.mp4')(0, 4)).rejects.toThrow('HTTP 403');
  });
});
