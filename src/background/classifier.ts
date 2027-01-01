import * as wasmOrt from 'onnxruntime-web/wasm';
import * as gpuOrt from 'onnxruntime-web/jspi';
import config from '../../model.json';
import { extraViews, inputShape, selfTestInput, toModelInput, type InputSpec, type PixelImage } from './preprocess';
import { aiLogit, calibratedProbability, modelProbabilities, type Calibration, type OutputSpec } from './score';

const { extraModel } = config;

type ModelEntry = (typeof config.models)[number] | typeof extraModel;
type Ort = typeof wasmOrt;
export type Backend = 'webgpu' | 'wasm';

export interface ModelScore {
  score: number;
  /** The probability of each model on its own, the main one first. */
  models: number[];
}

interface Classifier {
  session: wasmOrt.InferenceSession;
  id2label?: Record<string, string>;
}

interface Runtime {
  backend: Backend;
  ort: Ort;
  classifiers: Classifier[];
  /** The extra model, loaded with the first image that asks for it. */
  extra?: Promise<wasmOrt.InferenceSession>;
  extraFailed?: boolean;
  /** Settles once every use of the sessions so far has ended. */
  idle: Promise<unknown>;
}

interface Cascade {
  band: number[];
  shortestEdges: number[];
}

export const GPU_PLATFORMS = ['Mac'];
export const GPU_INIT_TIMEOUT_MS = 15_000;
export const SELF_TEST_TOLERANCE = 0.01;
const NUDGE_MS = 4;
/** Keeps the position biases of the extra model as small tables; written out they would take more than 100 MB. */
const MAX_FOLDED_BYTES = '200000';

/** What the extra model is in use for; it stays loaded while one of them wants it. */
const extraFor = { images: false, frames: false };

let loading: Promise<Runtime> | null = null;
let active: Runtime | null = null;
let gpuFailed = false;

const assetUrl = (path: string) => new URL(path, self.location.href).href;

const onnxFile = (model: ModelEntry) => Object.keys(model.files).find((file) => file.endsWith('.onnx'))!;

async function loadClassifier(ort: Ort, backend: Backend, model: ModelEntry): Promise<Classifier> {
  const session = await ort.InferenceSession.create(assetUrl(`models/${model.name}/${onnxFile(model)}`), {
    executionProviders: [backend],
    extra: { optimization: { constant_folding_max_output_size_in_bytes: MAX_FOLDED_BYTES } },
  });
  if (!('config.json' in model.files)) return { session };
  const res = await fetch(assetUrl(`models/${model.name}/config.json`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { session, id2label: (await res.json()).id2label };
}

/** Uses the sessions of a runtime one after another: on WebGPU two overlapping runs, as of an image and a video frame, never end. */
function inTurn<T>(runtime: Runtime, use: () => Promise<T>): Promise<T> {
  const turn = runtime.idle.then(use);
  runtime.idle = turn.catch(() => {});
  return turn;
}

/**
 * Waits for a run on the GPU. Firefox looks for finished GPU work only every 100 ms, so its results arrive late; an empty submission
 * makes it look at once.
 */
async function nudged<T>(run: Promise<T>): Promise<T> {
  if (!navigator.userAgent.includes('Firefox')) return run;
  const device = await (gpuOrt.env.webgpu.device as Promise<GPUDevice> | GPUDevice | undefined);
  const timer = setInterval(() => device?.queue.submit([]), NUDGE_MS);
  return run.finally(() => clearInterval(timer));
}

/** Runs a model for one of its outputs. Every output read from the GPU costs another wait, so the other one is left out. */
function runFor(runtime: Runtime, session: wasmOrt.InferenceSession, model: ModelEntry, input: Float32Array, video: boolean): Promise<Float32Array> {
  const output = video ? model.videoOutput : session.outputNames[0];
  return inTurn(runtime, async () => {
    const run = session.run(feedsOf(runtime.ort, session, model, input, video), [output]);
    return (await (runtime.backend === 'webgpu' ? nudged(run) : run))[output].data as Float32Array;
  });
}

async function createRuntime(ort: Ort, backend: Backend, wasmFile: string): Promise<Runtime> {
  ort.env.wasm.wasmPaths = { wasm: assetUrl(`ort/${wasmFile}`) };
  ort.env.wasm.numThreads = 1;
  const classifiers = await Promise.all(config.models.map((model) => loadClassifier(ort, backend, model)));
  return { backend, ort, classifiers, idle: Promise.resolve() };
}

function release(runtime: Runtime): void {
  for (const { session } of runtime.classifiers) void inTurn(runtime, () => session.release()).catch(() => {});
  releaseExtra(runtime);
}

function releaseExtra(runtime: Runtime): void {
  void runtime.extra?.then((session) => inTurn(runtime, () => session.release())).catch(() => {});
  runtime.extra = undefined;
}

function wantsGpu(): boolean {
  return (
    !gpuFailed &&
    GPU_PLATFORMS.some((platform) => navigator.platform.startsWith(platform)) &&
    'gpu' in navigator &&
    'Suspending' in WebAssembly &&
    new URL(self.location.href).searchParams.get('backend') !== 'wasm'
  );
}

function checkSelfTest(logit: number, expected: number): void {
  if (!(Math.abs(logit - expected) <= SELF_TEST_TOLERANCE)) throw new Error(`self-test logit ${logit}, expected ${expected}`);
}

async function loadGpu(): Promise<Runtime> {
  const runtime = await createRuntime(gpuOrt as unknown as Ort, 'webgpu', 'ort-wasm-simd-threaded.jspi.wasm');
  try {
    for (const [i, model] of config.models.entries()) {
      const [width, height] = inputShape(model.input as InputSpec);
      checkSelfTest(await modelLogit(runtime, i, selfTestInput(width, height)), model.selfTestLogit);
    }
  } catch (error) {
    release(runtime);
    throw error;
  }
  void Promise.resolve(gpuOrt.env.webgpu.device as Promise<GPUDevice> | GPUDevice | undefined)
    .then((device) => device?.lost)
    .then((info) => info && abandonGpu(runtime, `device lost: ${info.message}`));
  return runtime;
}

function withTimeout<T>(promise: Promise<T>, ms: number, onLate: (value: T) => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void promise.then(onLate, () => {});
      reject(new Error(`no answer within ${ms} ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function abandonGpu(runtime: Runtime, reason: unknown): void {
  if (active === runtime) {
    active = null;
    loading = null;
  }
  if (gpuFailed) return;
  gpuFailed = true;
  console.warn('[ai-watermark] WebGPU disabled, using WASM:', reason);
  release(runtime);
}

async function startRuntime(): Promise<Runtime> {
  if (wantsGpu()) {
    try {
      return await withTimeout(loadGpu(), GPU_INIT_TIMEOUT_MS, release);
    } catch (error) {
      gpuFailed = true;
      console.warn('[ai-watermark] WebGPU unavailable, using WASM:', error);
    }
  }
  return createRuntime(wasmOrt, 'wasm', 'ort-wasm-simd-threaded.wasm');
}

function load(): Promise<Runtime> {
  loading ??= startRuntime().then(
    (runtime) => {
      if (runtime.backend !== 'webgpu' || !gpuFailed) return (active = runtime);
      loading = null;
      return load();
    },
    (error) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** Loads the model that scores video frames, so that the time a frame takes can be measured without it. */
export async function warmUp(useExtra = false): Promise<void> {
  await withRuntime((runtime) => extraIfWanted(runtime, 'frames', useExtra));
}

export function activeBackend(): Backend {
  return active?.backend ?? (wantsGpu() ? 'webgpu' : 'wasm');
}

export async function decodeImage(blob: Blob): Promise<PixelImage> {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, channels: 4, data };
  } finally {
    bitmap.close();
  }
}

export async function reencodeAsJpeg(image: PixelImage, quality: number): Promise<PixelImage> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  return decodeImage(await canvas.convertToBlob({ type: 'image/jpeg', quality }));
}

/** The inputs of a model. Its video branch, behind the bool input `videoInput`, runs only for video frames, so images pay nothing for it. */
function feedsOf(ort: Ort, session: wasmOrt.InferenceSession, model: ModelEntry, input: Float32Array, video: boolean): Record<string, wasmOrt.Tensor> {
  const [width, height] = inputShape(model.input as InputSpec);
  const feeds: Record<string, wasmOrt.Tensor> = { [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, height, width]) };
  if (session.inputNames.includes(model.videoInput)) feeds[model.videoInput] = new ort.Tensor('bool', new Uint8Array([video ? 1 : 0]), [1]);
  return feeds;
}

async function modelLogit(runtime: Runtime, index: number, input: Float32Array): Promise<number> {
  const { session, id2label } = runtime.classifiers[index];
  const model = config.models[index];
  return aiLogit(await runFor(runtime, session, model, input, false), model.output as OutputSpec, id2label);
}

/** Scores the base view and, while the model's own probability is unclear, views at other sizes. Returns the highest logit. */
async function cascadeLogit(
  image: PixelImage,
  input: InputSpec,
  views: InputSpec,
  calibration: Calibration,
  { band, shortestEdges }: Cascade,
  logitOf: (input: Float32Array) => Promise<number>,
): Promise<number> {
  let logit = await logitOf(toModelInput(image, input));
  const score = calibratedProbability([logit], calibration);
  if (score < band[0] || score >= band[1]) return logit;
  for (const view of extraViews(image, views, shortestEdges)) logit = Math.max(logit, await logitOf(view));
  return logit;
}

async function extraModelLogit(runtime: Runtime, session: wasmOrt.InferenceSession, input: Float32Array): Promise<number> {
  return aiLogit(await runFor(runtime, session, extraModel, input, false), extraModel.output as OutputSpec);
}

async function loadExtra(runtime: Runtime): Promise<wasmOrt.InferenceSession> {
  const { session } = await inTurn(runtime, () => loadClassifier(runtime.ort, runtime.backend, extraModel));
  if (runtime.backend === 'webgpu') {
    const [width, height] = inputShape(extraModel.input as InputSpec);
    checkSelfTest(await extraModelLogit(runtime, session, selfTestInput(width, height)), extraModel.selfTestLogit);
  }
  return session;
}

/** The session of the extra model, or null once it failed to load on WASM too: then the main model scores alone. */
async function extraSession(runtime: Runtime): Promise<wasmOrt.InferenceSession | null> {
  if (runtime.extraFailed) return null;
  runtime.extra ??= loadExtra(runtime);
  try {
    return await runtime.extra;
  } catch (error) {
    runtime.extra = undefined;
    if (runtime.backend === 'webgpu') throw error;
    runtime.extraFailed = true;
    console.warn('[ai-watermark] the extra model does not load, using the main one alone:', error);
    return null;
  }
}

/** The session of the extra model if it is wanted; it is released once neither images nor video frames want it. */
async function extraIfWanted(runtime: Runtime, use: keyof typeof extraFor, wanted: boolean): Promise<wasmOrt.InferenceSession | null> {
  extraFor[use] = wanted;
  if (!extraFor.images && !extraFor.frames) releaseExtra(runtime);
  return wanted ? extraSession(runtime) : null;
}

async function scoreWith(runtime: Runtime, image: PixelImage, useExtra: boolean): Promise<ModelScore> {
  const { calibration, cascade } = config;
  const input = config.models[0].input as InputSpec;
  const logit = await cascadeLogit(image, input, input, calibration, cascade, (view) => modelLogit(runtime, 0, view));
  const models = modelProbabilities([logit], calibration);
  // For an image that is this clear the extra model hardly ever changes the result.
  const extra = logit < extraModel.neededFrom ? null : await extraIfWanted(runtime, 'images', useExtra);
  if (!extra) return { score: calibratedProbability([logit], calibration), models };
  const second = await cascadeLogit(
    image,
    extraModel.input as InputSpec,
    extraModel.cascade.input as InputSpec,
    extraModel.calibration,
    extraModel.cascade,
    (view) => extraModelLogit(runtime, extra, view),
  );
  return {
    score: calibratedProbability([logit, second], extraModel.combined),
    models: [...models, ...modelProbabilities([second], extraModel.calibration)],
  };
}

/** Runs work on the loaded runtime; when WebGPU fails, once more on WASM. */
async function withRuntime<T>(work: (runtime: Runtime) => Promise<T>): Promise<T> {
  const runtime = await load();
  try {
    return await work(runtime);
  } catch (error) {
    if (runtime.backend !== 'webgpu') throw error;
    abandonGpu(runtime, error);
    return work(await load());
  }
}

/** Scores an image with the main model and, if asked for, with the extra model on top. */
export async function scoreImage(image: PixelImage, useExtra = false): Promise<ModelScore> {
  return withRuntime((runtime) => scoreWith(runtime, image, useExtra));
}

/**
 * The calibrated video logit of a frame. It comes from the second output of a model, its last blocks and a head trained on video frames
 * on top of the shared first blocks: of the extra model if asked for, else of the main one. Frames get no extra views, which on videos
 * did not separate better and cost about as much again.
 */
export async function frameLogit(image: PixelImage, useExtra = false): Promise<number> {
  const [main] = config.models;
  return withRuntime(async (runtime) => {
    const extra = await extraIfWanted(runtime, 'frames', useExtra);
    const model = extra ? extraModel : main;
    const input = toModelInput(image, model.input as InputSpec);
    const [logit] = await runFor(runtime, extra ?? runtime.classifiers[0].session, model, input, true);
    const { weight, bias } = model.videoCalibration;
    return weight * logit + bias;
  });
}
