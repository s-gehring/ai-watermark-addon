import type { Mark } from './marks';
import type { MarksRequest, MarksResponse } from './marks-worker';
import type { PixelImage } from './preprocess';

/** As many images as the engine has in work at once. */
const WORKERS = 2;
/** Each check leaves a lot of memory behind, which the browser frees late; ending a worker frees it at once, and a new one starts quickly. */
export const IDLE_MS = 2000;

interface Member {
  worker: Worker;
  /** Searches that have not ended yet. */
  open: number;
  pending: Map<number, { resolve(mark: Mark | null): void; reject(error: Error): void }>;
}

export interface RunningSearch {
  found: Promise<Mark | null>;
  findCropped(): Promise<Mark | null>;
  end(): void;
}

const members: Member[] = [];
let nextId = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function addMember(): Member {
  const worker = new Worker(new URL('marks.js', self.location.href), { type: 'module' });
  const member: Member = { worker, open: 0, pending: new Map() };
  worker.onmessage = ({ data }: MessageEvent<MarksResponse>) => {
    const waiting = member.pending.get(data.id);
    member.pending.delete(data.id);
    if ('failed' in data) waiting?.reject(new Error('the watermark check failed'));
    else waiting?.resolve(data.mark);
  };
  worker.onerror = (event) => {
    worker.terminate();
    members.splice(members.indexOf(member), 1);
    for (const { reject } of member.pending.values()) reject(new Error(`the watermark worker failed: ${event.message}`));
    member.pending.clear();
  };
  members.push(member);
  return member;
}

function leastBusy(): Member {
  const best = members.reduce<Member | null>((least, member) => (least && least.open <= member.open ? least : member), null);
  return best && (best.open === 0 || members.length >= WORKERS) ? best : addMember();
}

/** Checks an image for watermarks on threads of their own, so that the model and the next image do not wait for it. */
export function searchMarks(image: PixelImage): RunningSearch {
  clearTimeout(idleTimer);
  const member = leastBusy();
  const id = nextId++;
  const ask = (request: MarksRequest) =>
    new Promise<Mark | null>((resolve, reject) => {
      member.pending.set(id, { resolve, reject });
      member.worker.postMessage(request);
    });
  member.open++;
  const found = ask({ id, task: 'find', image });
  found.catch(() => {});
  return {
    found,
    findCropped: () => ask({ id, task: 'crop' }),
    end: () => {
      member.open--;
      member.worker.postMessage({ id, task: 'end' } satisfies MarksRequest);
      if (members.some(({ open }) => open)) return;
      idleTimer = setTimeout(() => members.splice(0).forEach(({ worker }) => worker.terminate()), IDLE_MS);
    },
  };
}
