import * as wasmOrt from 'onnxruntime-web/wasm';
import * as gpuOrt from 'onnxruntime-web/jspi';
import config from '../../model.json';
import { readExtraModel } from '../shared/extra-model';
import { extraViews, inputShape, selfTestInput, toModelInput, type InputSpec, type PixelImage } from './preprocess';
import { aiLogit, calibratedProbability, modelProbabilities, type Calibration, type OutputSpec } from './score';

const { extraModel } = config;

type ModelEntry = (typeof config.models)[number];
type Ort = typeof wasmOrt;
export type Backend = 'webgpu' | 'wasm';

export interface ModelScore {
  score: number;
  /** The probability of each model on its own, the bundled one first. */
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
  /** The downloaded model, loaded with the first image that asks for it; null when it is not stored. */
  extra?: Promise<wasmOrt.InferenceSession | null>;
  extraFailed?: boolean;
}

interface Cascade {
  band: number[];
  shortestEdges: number[];
}

export const GPU_PLATFORMS = ['Mac'];
export const GPU_INIT_TIMEOUT_MS = 15_000;
export const SELF_TEST_TOLERANCE = 0.01;

let loading: Promise<Runtime> | null = null;
let active: Runtime | null = null;
let gpuFailed = false;

const assetUrl = (path: string) => new URL(path, self.location.href).href;

const onnxFile = (model: ModelEntry) => Object.keys(model.files).find((file) => file.endsWith('.onnx'))!;

async function loadClassifier(ort: Ort, backend: Backend, model: ModelEntry): Promise<Classifier> {
  const session = await ort.InferenceSession.create(assetUrl(`models/${model.name}/${onnxFile(model)}`), {
    executionProviders: [backend],
  });
  if (!('config.json' in model.files)) return { session };
  const res = await fetch(assetUrl(`models/${model.name}/config.json`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { session, id2label: (await res.json()).id2label };
}

async function createRuntime(ort: Ort, backend: Backend, wasmFile: string): Promise<Runtime> {
  ort.env.wasm.wasmPaths = { wasm: assetUrl(`ort/${wasmFile}`) };
  ort.env.wasm.numThreads = 1;
  return { backend, ort, classifiers: await Promise.all(config.models.map((model) => loadClassifier(ort, backend, model))) };
}

function release(runtime: Runtime): void {
  for (const { session } of runtime.classifiers) void session.release().catch(() => {});
  releaseExtra(runtime);
}

function releaseExtra(runtime: Runtime): void {
  void runtime.extra?.then((session) => session?.release()).catch(() => {});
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

export async function warmUp(): Promise<void> {
  await load();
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

/** Runs a model. Its video branch, behind the bool input `videoInput`, runs only for video frames, so images pay nothing for it. */
async function run(runtime: Runtime, index: number, input: Float32Array, video = false): Promise<wasmOrt.InferenceSession.OnnxValueMapType> {
  const model = config.models[index];
  const [width, height] = inputShape(model.input as InputSpec);
  const { session } = runtime.classifiers[index];
  const feeds: Record<string, wasmOrt.Tensor> = { [session.inputNames[0]]: new runtime.ort.Tensor('float32', input, [1, 3, height, width]) };
  if (session.inputNames.includes(model.videoInput)) feeds[model.videoInput] = new runtime.ort.Tensor('bool', new Uint8Array([video ? 1 : 0]), [1]);
  return session.run(feeds);
}

async function modelLogit(runtime: Runtime, index: number, input: Float32Array): Promise<number> {
  const { session, id2label } = runtime.classifiers[index];
  const output = await run(runtime, index, input);
  return aiLogit(output[session.outputNames[0]].data as Float32Array, config.models[index].output as OutputSpec, id2label);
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

async function extraModelLogit({ ort }: Runtime, session: wasmOrt.InferenceSession, input: Float32Array): Promise<number> {
  const [width, height] = inputShape(extraModel.input as InputSpec);
  const output = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, height, width]) });
  return aiLogit(output[session.outputNames[0]].data as Float32Array, extraModel.output as OutputSpec);
}

async function loadExtra(runtime: Runtime): Promise<wasmOrt.InferenceSession | null> {
  const bytes = await readExtraModel();
  if (!bytes) return null;
  const session = await runtime.ort.InferenceSession.create(bytes, { executionProviders: [runtime.backend] });
  if (runtime.backend === 'webgpu') {
    const [width, height] = inputShape(extraModel.input as InputSpec);
    checkSelfTest(await extraModelLogit(runtime, session, selfTestInput(width, height)), extraModel.selfTestLogit);
  }
  return session;
}

/**
 * The session of the downloaded model. A missing file is looked for again with the next image, as the download may still come.
 * A file that does not load on WASM either is given up, and the bundled model scores alone.
 */
async function extraSession(runtime: Runtime): Promise<wasmOrt.InferenceSession | null> {
  if (runtime.extraFailed) return null;
  runtime.extra ??= loadExtra(runtime);
  try {
    const session = await runtime.extra;
    if (!session) runtime.extra = undefined;
    return session;
  } catch (error) {
    runtime.extra = undefined;
    if (runtime.backend === 'webgpu') throw error;
    runtime.extraFailed = true;
    console.warn('[ai-watermark] the extra model does not load, using the bundled one alone:', error);
    return null;
  }
}

async function scoreWith(runtime: Runtime, image: PixelImage, useExtra: boolean): Promise<ModelScore> {
  const { calibration, cascade } = config;
  const input = config.models[0].input as InputSpec;
  const logit = await cascadeLogit(image, input, input, calibration, cascade, (view) => modelLogit(runtime, 0, view));
  const models = modelProbabilities([logit], calibration);
  if (!useExtra) releaseExtra(runtime);
  const extra = useExtra ? await extraSession(runtime) : null;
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

/** Scores an image with the bundled model and, if asked for and downloaded, with the extra model on top. */
export async function scoreImage(image: PixelImage, useExtra = false): Promise<ModelScore> {
  return withRuntime((runtime) => scoreWith(runtime, image, useExtra));
}

/**
 * The video logit of a frame: the model's second output, its last blocks and a head trained on video frames on top of the shared
 * first blocks. Frames get no extra views, which on videos did not separate better and cost about as much again.
 */
export async function frameLogit(image: PixelImage): Promise<number> {
  const [model] = config.models;
  return withRuntime(async (runtime) => {
    const output = await run(runtime, 0, toModelInput(image, model.input as InputSpec), true);
    return (output[model.videoOutput].data as Float32Array)[0];
  });
}
