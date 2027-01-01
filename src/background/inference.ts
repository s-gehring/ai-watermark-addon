import type { Verdict, WatermarkScheme } from '../shared/messages';
import { mayBeSuspended } from './lifetime';
import type { Checks, EncodedImage, FrameRequest, TimedScore, WorkerCommand, WorkerRequest, WorkerResponse } from './worker';

export const STALL_TIMEOUT_MS = 60_000;
export const KEEP_AWAKE_MS = 10_000;
export const KEEP_LOADED_MS = 5 * 60_000;
const STALLED_KEY = 'modelStalled';

export const WORKER_LOST = Symbol('worker lost');
type Lost = typeof WORKER_LOST;

export interface HeldImage {
  score(): Promise<Verdict | Lost>;
  discard(): void;
}

type ImageAnswer = Verdict | 'held' | Lost;
type Answer = ImageAnswer | { scheme: WatermarkScheme | null } | TimedScore;
type Backend = WorkerResponse['backend'];

const FAILED: Verdict = { ok: false, error: 'model' };

let worker: Worker | null = null;
let nextId = 0;
let stallTimer: ReturnType<typeof setTimeout> | undefined;
let keepAwake: ReturnType<typeof setInterval> | undefined;
let stalled = false;
let backend: Backend | null = null;
interface Open {
  resolve(answer: Answer): void;
  reported: Backend | null;
}

const pending = new Map<number, Open>();
const scoring = new Set<number>();
const lost = new WeakSet<Worker>();
const stalledBefore = browser.storage.session.get(STALLED_KEY).then(
  (stored) => {
    stalled ||= stored[STALLED_KEY] === true;
  },
  () => {},
);

/** On phones memory is too short to keep the models loaded without need. */
const keepsLoaded = mayBeSuspended()
  ? browser.runtime.getPlatformInfo().then(
      ({ os }) => os !== 'android',
      () => false,
    )
  : Promise.resolve(false);

// Only a call into the parent process resets the idle timer that suspends this event page; timers and open requests do not.
function stayAwake(): void {
  void browser.runtime.getPlatformInfo().catch(() => {});
}

function watchForStall(): void {
  clearTimeout(stallTimer);
  clearInterval(keepAwake);
  if (!pending.size) {
    if (worker) void keepLoaded();
    return;
  }
  stallTimer = setTimeout(onStall, STALL_TIMEOUT_MS);
  keepAwake = setInterval(stayAwake, KEEP_AWAKE_MS);
}

/** Loading the models takes about two seconds, so they stay loaded for a while after the last image. */
async function keepLoaded(): Promise<void> {
  if (!(await keepsLoaded) || pending.size) return;
  const until = performance.now() + KEEP_LOADED_MS;
  clearInterval(keepAwake);
  keepAwake = setInterval(() => (performance.now() < until ? stayAwake() : clearInterval(keepAwake)), KEEP_AWAKE_MS);
}

function settle(id: number, answer: Answer): void {
  pending.get(id)?.resolve(answer);
  pending.delete(id);
}

function onStall(): void {
  stalled = true;
  void browser.storage.session.set({ [STALLED_KEY]: true }).catch(() => {});
  const [id, hanging] = pending.entries().next().value ?? [];
  if (id !== undefined && hanging?.reported !== 'webgpu') settle(id, FAILED);
  discardWorker('gave no answer in time');
}

function discardWorker(reason: string): void {
  console.error('[ai-watermark] worker', reason);
  if (worker) lost.add(worker);
  worker?.terminate();
  worker = null;
  backend = null;
  for (const { resolve } of pending.values()) resolve(WORKER_LOST);
  pending.clear();
  scoring.clear();
  watchForStall();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(browser.runtime.getURL(stalled ? 'worker.js?backend=wasm' : 'worker.js'), { type: 'module' });
  created.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    backend = data.backend;
    settle(data.id, 'held' in data ? 'held' : 'verdict' in data ? data.verdict : data);
    if (scoring.delete(data.id) || !scoring.size) watchForStall();
  };
  created.onerror = (event) => discardWorker(`failed: ${event.message}`);
  worker = created;
  return created;
}

function ask<T extends Answer = ImageAnswer>(message: WorkerRequest | FrameRequest | WorkerCommand, transfer: Transferable[] = []): Promise<T> {
  return new Promise((resolve) => {
    pending.set(message.id, { resolve: resolve as (answer: Answer) => void, reported: backend });
    const scores = 'command' in message || ('task' in message && message.task === 'score');
    if (scores) scoring.add(message.id);
    if (scores || pending.size === 1) watchForStall();
    ensureWorker().postMessage(message, transfer);
  });
}

export function usesGpu(): boolean {
  return backend === 'webgpu';
}

export async function markInFrame(frame: EncodedImage): Promise<WatermarkScheme | null> {
  await stalledBefore;
  const answer = await ask<Answer>({ id: nextId++, frame, task: 'mark' }, [frame.bytes]);
  return typeof answer === 'object' && 'scheme' in answer && !('ok' in answer) ? answer.scheme : null;
}

export async function scoreFrame(frame: EncodedImage, extraModel: boolean): Promise<TimedScore> {
  await stalledBefore;
  const answer = await ask<Answer>({ id: nextId++, frame, task: 'score', extraModel }, [frame.bytes]);
  return typeof answer === 'object' && 'ms' in answer ? answer : { logit: null, ms: 0 };
}

export async function prepare(image: EncodedImage, original: EncodedImage | null, checks: Checks): Promise<Verdict | HeldImage | Lost> {
  await stalledBefore;
  const id = nextId++;
  const holder = ensureWorker();
  const answer = await ask({ id, ...image, original, ...checks }, original ? [image.bytes, original.bytes] : [image.bytes]);
  if (answer !== 'held') return answer;
  return {
    score: async () => {
      if (lost.has(holder)) return WORKER_LOST;
      const verdict = await ask({ id, command: 'score' });
      return verdict === 'held' ? FAILED : verdict;
    },
    discard: () => worker?.postMessage({ id, command: 'drop' } satisfies WorkerCommand),
  };
}
