import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import config from '../../model.json';
import type { PixelImage } from '../../src/background/preprocess';

const SELF_TEST_LOGIT = config.models[0].selfTestLogit;
const GPU_LOGIT = 3;
const WASM_LOGIT = -3;

interface FakeOrt {
  created: number;
  runs: number;
  videoFlags: number[];
  /** The outputs asked for, one entry per run of either model. */
  fetched: (readonly string[])[];
  submit: ReturnType<typeof vi.fn>;
  released: number;
  createError: Error | null;
  createHangs: boolean;
  selfTestLogit: number;
  logit: number;
  runError: Error | null;
  /** Sessions in use right now. A second one never ends, as with the real runtime on WebGPU. */
  busy: number;
  beforeRun: () => Promise<void> | void;
  lose: (info: { message: string }) => void;
  env: { wasm: Record<string, unknown>; webgpu: { device?: Promise<{ lost: Promise<{ message: string }>; queue: { submit: FakeOrt['submit'] } }> } };
  InferenceSession: { create: (model?: string) => Promise<unknown> };
  /** The answers of the extra model. */
  extra: { created: number; runs: number; released: number; videoFlags: number[]; logit: number; selfTestLogit: number; createError: Error | null };
  Tensor: new (type: string, data: Float32Array | Uint8Array, dims: number[]) => { data: Float32Array | Uint8Array };
}

const isSelfTest = (data: Float32Array) => data.length > 1 && data[1] === Math.fround(Math.sin(12.9898) * 2);

/** Kept from before any test fakes the timers. */
const nextTurn = setImmediate;

async function alone<T>(ort: FakeOrt, use: () => T): Promise<T> {
  if (ort.busy++) return new Promise(() => {});
  try {
    await new Promise((resolve) => nextTurn(resolve));
    await ort.beforeRun();
    return use();
  } finally {
    ort.busy--;
  }
}

function fakeOrt(logit: number): FakeOrt {
  const ort: FakeOrt = {
    created: 0,
    runs: 0,
    videoFlags: [],
    fetched: [],
    submit: vi.fn(),
    released: 0,
    createError: null,
    createHangs: false,
    selfTestLogit: SELF_TEST_LOGIT,
    logit,
    runError: null,
    busy: 0,
    beforeRun: () => {},
    lose: () => {},
    env: { wasm: {}, webgpu: {} },
    extra: { created: 0, runs: 0, released: 0, videoFlags: [], logit: 0, selfTestLogit: config.extraModel.selfTestLogit, createError: null },
    InferenceSession: {
      create: async (model) => {
        if (model?.includes(config.extraModel.name)) return extraSession(ort);
        ort.created++;
        if (ort.createHangs) return new Promise(() => {});
        if (ort.createError) throw ort.createError;
        const lost = new Promise<{ message: string }>((resolve) => (ort.lose = resolve));
        ort.env.webgpu.device = Promise.resolve({ lost, queue: { submit: ort.submit } });
        return {
          inputNames: ['pixel_values', 'video'],
          outputNames: ['logits', 'video_logits'],
          run: ({ pixel_values: input, video }: { pixel_values: { data: Float32Array }; video: { data: Uint8Array } }, outputs: readonly string[]) =>
            alone(ort, () => {
              ort.fetched.push(outputs);
              ort.runs++;
              ort.videoFlags.push(video.data[0]);
              if (ort.runError) throw ort.runError;
              const value = isSelfTest(input.data) ? ort.selfTestLogit : ort.logit;
              // as the model's If node: the video branch runs only when asked, else the output is 0
              return { logits: { data: new Float32Array([value]) }, video_logits: { data: new Float32Array([video.data[0] ? value + 1 : 0]) } };
            }),
          release: async () => {
            ort.released++;
          },
        };
      },
    },
    Tensor: class {
      constructor(
        readonly type: string,
        readonly data: Float32Array | Uint8Array,
        readonly dims: number[],
      ) {}
    },
  };
  return ort;
}

function extraSession(ort: FakeOrt) {
  ort.extra.created++;
  if (ort.extra.createError) throw ort.extra.createError;
  return {
    inputNames: ['pixel_values', 'video'],
    outputNames: ['logits', 'video_logits'],
    run: ({ pixel_values: input, video }: { pixel_values: { data: Float32Array }; video: { data: Uint8Array } }, outputs: readonly string[]) =>
      alone(ort, () => {
        ort.fetched.push(outputs);
        ort.extra.runs++;
        ort.extra.videoFlags.push(video.data[0]);
        const value = isSelfTest(input.data) ? ort.extra.selfTestLogit : ort.extra.logit;
        return { logits: { data: new Float32Array([value]) }, video_logits: { data: new Float32Array([video.data[0] ? value + 1 : 0]) } };
      }),
    release: async () => {
      ort.extra.released++;
    },
  };
}

const fakes = vi.hoisted(() => {
  const current = { wasm: null as unknown as FakeOrt, gpu: null as unknown as FakeOrt };
  const module = (name: 'wasm' | 'gpu') => ({
    get env() {
      return current[name].env;
    },
    get InferenceSession() {
      return current[name].InferenceSession;
    },
    get Tensor() {
      return current[name].Tensor;
    },
  });
  return { current, module };
});
vi.mock('onnxruntime-web/wasm', () => fakes.module('wasm'));
vi.mock('onnxruntime-web/jspi', () => fakes.module('gpu'));

const image: PixelImage = { width: 400, height: 400, channels: 4, data: new Uint8ClampedArray(400 * 400 * 4) };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const frameLogitOf = ({ videoCalibration }: { videoCalibration: { weight: number; bias: number } }, logit: number) => videoCalibration.weight * logit + videoCalibration.bias;
const scoreOf = (logit: number) => sigmoid(config.calibration.bias + config.calibration.weights[0] * logit);

let wasm: FakeOrt;
let gpu: FakeOrt;
let classifier: typeof import('../../src/background/classifier');

async function setup({ hasGpu = true, hasJspi = true, platform = 'MacIntel', url = 'moz-extension://x/worker.js', userAgent = 'Firefox/162.0' } = {}) {
  vi.stubGlobal('self', { location: { href: url } });
  vi.stubGlobal('navigator', hasGpu ? { platform, userAgent, gpu: {} } : { platform, userAgent });
  vi.stubGlobal('WebAssembly', hasJspi ? { Suspending: class {} } : {});
  classifier = await import('../../src/background/classifier');
}

beforeEach(() => {
  vi.resetModules();
  wasm = fakeOrt(WASM_LOGIT);
  gpu = fakeOrt(GPU_LOGIT);
  fakes.current.wasm = wasm;
  fakes.current.gpu = gpu;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('backend selection', () => {
  it('runs on WebGPU on a Mac when the self-test matches', async () => {
    await setup();
    const { score } = await classifier.scoreImage(image);
    expect(score).toBeCloseTo(scoreOf(GPU_LOGIT));
    expect(classifier.activeBackend()).toBe('webgpu');
    expect(wasm.created).toBe(0);
    expect(gpu.env.wasm.wasmPaths).toEqual({ wasm: 'moz-extension://x/ort/ort-wasm-simd-threaded.jspi.wasm' });
  });

  it.each([
    ['on Windows', { platform: 'Win32' }],
    ['on Linux', { platform: 'Linux x86_64' }],
    ['on Android', { platform: 'Linux armv81' }],
    ['when WebGPU is missing', { hasGpu: false }],
    ['when JSPI is missing', { hasJspi: false }],
    ['when the worker was started for WASM', { url: 'moz-extension://x/worker.js?backend=wasm' }],
  ])('stays on WASM %s', async (_, options) => {
    await setup(options);
    const { score } = await classifier.scoreImage(image);
    expect(score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
    expect(gpu.created).toBe(0);
    expect(wasm.env.wasm.wasmPaths).toEqual({ wasm: 'moz-extension://x/ort/ort-wasm-simd-threaded.wasm' });
  });

  it('reports the backend the first run will start on before a model is loaded', async () => {
    await setup();
    expect(classifier.activeBackend()).toBe('webgpu');
    await setup({ platform: 'Win32' });
    expect(classifier.activeBackend()).toBe('wasm');
    await setup({ url: 'moz-extension://x/worker.js?backend=wasm' });
    expect(classifier.activeBackend()).toBe('wasm');
  });

  it('falls back to WASM when the WebGPU session cannot be created', async () => {
    gpu.createError = new Error('no adapter');
    await setup();
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
  });

  it('falls back to WASM and releases the WebGPU session when the self-test deviates', async () => {
    gpu.selfTestLogit = SELF_TEST_LOGIT + 0.02;
    await setup();
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
    expect(gpu.released).toBe(1);
  });

  it('falls back to WASM when the self-test returns NaN', async () => {
    gpu.selfTestLogit = Number.NaN;
    await setup();
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
  });

  it('falls back to WASM when WebGPU does not start in time', async () => {
    vi.useFakeTimers();
    gpu.createHangs = true;
    await setup();
    const scored = classifier.scoreImage(image);
    await vi.advanceTimersByTimeAsync(classifier.GPU_INIT_TIMEOUT_MS);
    expect((await scored).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
  });
});

describe('results from the GPU', () => {
  it('reads only the output it needs', async () => {
    await setup();
    await classifier.scoreImage(image, true);
    expect(gpu.fetched.every((outputs) => outputs.join() === 'logits')).toBe(true);
    await classifier.frameLogit(image);
    await classifier.frameLogit(image, true);
    expect(gpu.fetched.slice(-2)).toEqual([['video_logits'], ['video_logits']]);
  });

  it.each([
    ['nudges Firefox to look for them while a run is open', 'Firefox/162.0', true],
    ['leaves other browsers alone', 'Chrome/158.0', false],
  ])('%s', async (_, userAgent, nudged) => {
    await setup({ userAgent });
    await classifier.scoreImage(image);
    gpu.submit.mockClear();
    vi.useFakeTimers();
    let finish = () => {};
    const open = new Promise<void>((resolve) => (finish = resolve));
    gpu.beforeRun = () => open;
    const scored = classifier.scoreImage(image);
    await vi.advanceTimersByTimeAsync(100);
    expect(gpu.submit.mock.calls.length > 0).toBe(nudged);
    finish();
    vi.useRealTimers();
    await scored;
    gpu.submit.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gpu.submit).not.toHaveBeenCalled();
  });
});

describe('overlapping requests', () => {
  it('uses the sessions one after another, so that images and video frames do not block each other on WebGPU', async () => {
    await setup();
    await classifier.scoreImage(image);
    const { create } = gpu.InferenceSession;
    gpu.InferenceSession.create = (model) => alone(gpu, () => create(model));
    const [first, frame, second, extraFrame] = await Promise.all([
      classifier.scoreImage(image, true),
      classifier.frameLogit(image),
      classifier.scoreImage(image, true),
      classifier.frameLogit(image, true),
    ]);
    expect(first.models).toHaveLength(2);
    expect(second).toEqual(first);
    expect(frame).toBeCloseTo(frameLogitOf(config.models[0], GPU_LOGIT + 1), 5);
    expect(extraFrame).toBeCloseTo(frameLogitOf(config.extraModel, gpu.extra.logit + 1), 5);
    expect(classifier.activeBackend()).toBe('webgpu');
  });

  it('goes on with the next request after a run that failed', async () => {
    await setup({ hasGpu: false });
    wasm.runError = new Error('out of memory');
    const failed = classifier.scoreImage(image);
    await expect(failed).rejects.toThrow('out of memory');
    wasm.runError = null;
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
  });
});

describe('fallback while running', () => {
  it('rescores the image on WASM and stays there when a WebGPU run fails', async () => {
    await setup();
    await classifier.scoreImage(image);
    gpu.runError = new Error('mapAsync failed');
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    gpu.runError = null;
    const gpuRuns = gpu.runs;
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(gpu.runs).toBe(gpuRuns);
    expect(gpu.released).toBe(1);
    expect(classifier.activeBackend()).toBe('wasm');
  });

  it('switches to WASM after the GPU device is lost', async () => {
    await setup();
    await classifier.scoreImage(image);
    gpu.lose({ message: 'driver reset' });
    await vi.waitFor(() => expect(classifier.activeBackend()).toBe('wasm'));
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
  });

  it('starts on WASM when the GPU device is lost during the self-test', async () => {
    await setup();
    const originalCreate = gpu.InferenceSession.create;
    gpu.InferenceSession.create = async () => {
      const session = await originalCreate();
      queueMicrotask(() => gpu.lose({ message: 'driver reset' }));
      return session;
    };
    expect((await classifier.scoreImage(image)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(classifier.activeBackend()).toBe('wasm');
  });

  it('passes WASM errors through', async () => {
    await setup({ hasGpu: false });
    wasm.runError = new Error('out of memory');
    await expect(classifier.scoreImage(image)).rejects.toThrow('out of memory');
  });
});


describe('extra views', () => {
  const unclear = (Math.log(0.7 / 0.3) - config.calibration.bias) / config.calibration.weights[0];

  it('looks at an unclear image again at other sizes without the video branch, but scores a video frame in one run with it', async () => {
    wasm = fakes.current.wasm = fakeOrt(unclear);
    await setup({ platform: 'Linux x86_64' });
    await classifier.scoreImage(image);
    const withViews = wasm.runs;
    expect(withViews).toBeGreaterThan(1);
    expect(wasm.videoFlags.every((flag) => flag === 0)).toBe(true);
    expect(await classifier.frameLogit(image)).toBeCloseTo(frameLogitOf(config.models[0], unclear + 1), 5);
    expect(wasm.runs - withViews).toBe(1);
    expect(wasm.videoFlags.at(-1)).toBe(1);
  });
});

describe('extra model', () => {
  const { weights, bias } = config.extraModel.combined;
  const combined = (first: number, second: number) => sigmoid(bias + weights[0] * first + weights[1] * second);

  it('combines both models when it is switched on, and names the probability of each', async () => {
    await setup({ hasGpu: false });
    wasm.extra.logit = 20;
    const { score, models } = await classifier.scoreImage(image, true);
    expect(score).toBeCloseTo(combined(WASM_LOGIT, 20));
    expect(models).toHaveLength(2);
    expect(models[0]).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(models[1]).toBeCloseTo(sigmoid(config.extraModel.calibration.bias + config.extraModel.calibration.weights[0] * 20));
  });

  it('is not loaded while it is switched off, and released when it is switched off again', async () => {
    await setup({ hasGpu: false });
    const alone = await classifier.scoreImage(image);
    expect(alone.models).toHaveLength(1);
    expect(wasm.extra.created).toBe(0);
    await classifier.scoreImage(image, true);
    await classifier.scoreImage(image, true);
    expect(wasm.extra.created).toBe(1);
    await classifier.scoreImage(image);
    expect(wasm.extra.released).toBe(1);
  });

  it('is neither loaded nor asked about an image the main model finds clearly real', async () => {
    await setup({ hasGpu: false });
    wasm.extra.logit = 20;
    wasm.logit = config.extraModel.neededFrom - 1;
    expect((await classifier.scoreImage(image, true)).models).toEqual([scoreOf(config.extraModel.neededFrom - 1)]);
    expect(wasm.extra.created).toBe(0);
    wasm.logit = config.extraModel.neededFrom;
    expect((await classifier.scoreImage(image, true)).models).toHaveLength(2);
  });

  it('looks at an image it finds unclear again at other sizes', async () => {
    const { calibration } = config.extraModel;
    await setup({ hasGpu: false });
    wasm.extra.logit = (Math.log(0.7 / 0.3) - calibration.bias) / calibration.weights[0];
    await classifier.scoreImage({ ...image, width: 800, height: 800, data: new Uint8ClampedArray(800 * 800 * 4) }, true);
    expect(wasm.extra.runs).toBe(1 + config.extraModel.cascade.shortestEdges.length);
  });

  it('scores a video frame alone, in one run with its video branch', async () => {
    await setup({ hasGpu: false });
    wasm.extra.logit = 3;
    await classifier.warmUp(true);
    const runs = wasm.runs;
    expect(await classifier.frameLogit(image, true)).toBeCloseTo(frameLogitOf(config.extraModel, 4), 5);
    expect(wasm.extra.videoFlags).toEqual([1]);
    expect(wasm.runs).toBe(runs);
  });

  it('leaves video frames to the main model when its file does not load', async () => {
    await setup({ hasGpu: false });
    wasm.extra.createError = new Error('out of memory');
    expect(await classifier.frameLogit(image, true)).toBeCloseTo(frameLogitOf(config.models[0], WASM_LOGIT + 1), 5);
  });

  it('stays loaded until neither images nor video frames use it', async () => {
    await setup({ hasGpu: false });
    await classifier.frameLogit(image, true);
    await classifier.scoreImage(image);
    expect(wasm.extra.released).toBe(0);
    await classifier.frameLogit(image);
    await vi.waitFor(() => expect(wasm.extra.released).toBe(1));
    expect(wasm.extra.created).toBe(1);
  });

  it('leaves the main model alone in charge when its file does not load', async () => {
    await setup({ hasGpu: false });
    wasm.extra.createError = new Error('out of memory');
    for (let i = 0; i < 2; i++) expect((await classifier.scoreImage(image, true)).score).toBeCloseTo(scoreOf(WASM_LOGIT));
    expect(wasm.extra.created).toBe(1);
  });

  it('moves both models to WASM when its self-test deviates on WebGPU', async () => {
    gpu.extra.selfTestLogit += 0.02;
    await setup();
    const { score } = await classifier.scoreImage(image, true);
    expect(score).toBeCloseTo(combined(WASM_LOGIT, wasm.extra.logit));
    expect(classifier.activeBackend()).toBe('wasm');
  });
});
