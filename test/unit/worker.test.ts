import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PixelImage } from '../../src/background/preprocess';
import type { FrameRequest, WorkerCommand, WorkerRequest, WorkerResponse } from '../../src/background/worker';

const classifier = vi.hoisted(() => ({ activeBackend: vi.fn(), decodeImage: vi.fn(), frameLogit: vi.fn(), reencodeAsJpeg: vi.fn(), scoreImage: vi.fn(), warmUp: vi.fn() }));
const search = vi.hoisted(() => ({ start: vi.fn(), findCropped: vi.fn(), end: vi.fn() }));
const marks = vi.hoisted(() => ({ detectVideoMark: vi.fn() }));
const metadata = vi.hoisted(() => ({ detectAiMetadata: vi.fn() }));

vi.mock('../../src/background/classifier', () => classifier);
vi.mock('../../src/background/marks-pool', () => ({
  searchMarks: (image: PixelImage) => ({ found: search.start(image), findCropped: search.findCropped, end: search.end }),
}));
vi.mock('../../src/background/metadata', () => metadata);
vi.mock('../../src/background/video-marks', () => marks);

const REENCODED = { width: 1, height: 1, channels: 4, data: [0, 0, 0, 255] } satisfies PixelImage;
type Scored = Extract<WorkerResponse, { verdict: unknown }>;

const scope = {
  postMessage: vi.fn(),
  onmessage: null as ((event: { data: WorkerRequest | FrameRequest | WorkerCommand }) => void) | null,
  location: { href: 'https://worker.test/worker.js' },
};
let nextId = 0;

const encoded = (width: number, height: number) => ({ bytes: new Uint16Array([width, height]).buffer as ArrayBuffer, type: 'image/png' });

function send(displayed: [number, number], original: [number, number] | null, checkWatermark = false, checkMetadata = false): number {
  const id = nextId++;
  scope.onmessage!({
    data: { id, ...encoded(...displayed), original: original && encoded(...original), checkMetadata, checkWatermark, extraModel: true },
  });
  return id;
}

function run(...image: Parameters<typeof send>): Promise<Scored> {
  return new Promise((resolve) => {
    scope.postMessage.mockImplementation((response: WorkerResponse) => {
      if ('held' in response) scope.onmessage!({ data: { id: response.id, command: 'score' } });
      else if ('verdict' in response) resolve(response);
    });
    send(...image);
  });
}

const answers = () => scope.postMessage.mock.calls.map(([response]) => response as WorkerResponse);

const sizeOf = ({ width, height }: PixelImage) => [width, height];

beforeAll(async () => {
  vi.stubGlobal('self', scope);
  await import('../../src/background/worker');
});

beforeEach(() => {
  vi.clearAllMocks();
  scope.postMessage.mockReset();
  classifier.decodeImage.mockImplementation(async (blob: Blob): Promise<PixelImage> => {
    const [width, height] = new Uint16Array(await blob.arrayBuffer());
    return { width, height, channels: 4, data: new Uint8ClampedArray(width * height * 4) };
  });
  classifier.activeBackend.mockReturnValue('wasm');
  classifier.reencodeAsJpeg.mockResolvedValue(REENCODED);
  classifier.scoreImage.mockResolvedValue({ score: 0.1, models: [0.1] });
  search.start.mockResolvedValue(null);
  search.findCropped.mockResolvedValue(null);
  metadata.detectAiMetadata.mockReturnValue(null);
});

describe('worker', () => {
  it('scores the larger variant of a thumbnail, reduced to 800 px and re-encoded as JPEG 80', async () => {
    const { verdict } = await run([400, 300], [1600, 1200]);
    expect(verdict).toMatchObject({ ok: true, source: 'model', score: 0.1 });
    const [reduced, quality] = classifier.reencodeAsJpeg.mock.calls[0];
    expect(sizeOf(reduced)).toEqual([800, 600]);
    expect(quality).toBe(0.8);
    expect(classifier.scoreImage).toHaveBeenCalledExactlyOnceWith(REENCODED, true);
  });

  it('keeps the unmodified variant for the watermark checks', async () => {
    await run([400, 300], [1600, 1200], true);
    expect(sizeOf(search.start.mock.calls[0][0])).toEqual([1600, 1200]);
    expect(classifier.scoreImage).toHaveBeenCalledExactlyOnceWith(REENCODED, true);
  });

  it.each([
    ['is not a thumbnail', [800, 600], [1600, 1200]],
    ['has no larger variant', [400, 300], null],
    ['has a variant of another aspect ratio', [400, 300], [1600, 900]],
    ['has a variant of the same size', [400, 300], [400, 300]],
  ] as const)('scores the displayed image when it %s', async (_, displayed, original) => {
    await run([...displayed], original && [...original]);
    expect(classifier.reencodeAsJpeg).not.toHaveBeenCalled();
    expect(sizeOf(classifier.scoreImage.mock.calls[0][0])).toEqual([...displayed]);
  });

  it.each([
    ['runs the model during the watermark checks on the GPU', 'webgpu', 1],
    ['runs the model after the watermark checks on the CPU, where a watermark saves the long run', 'wasm', 0],
  ])('%s', async (_, backend, runsBefore) => {
    classifier.activeBackend.mockReturnValue(backend);
    let finish = (_: null) => {};
    search.start.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const answer = run([400, 300], null, true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(classifier.scoreImage).toHaveBeenCalledTimes(runsBefore);
    finish(null);
    expect((await answer).verdict).toMatchObject({ ok: true, source: 'model', score: 0.1, watermark: 'clear' });
    expect(classifier.scoreImage).toHaveBeenCalledExactlyOnceWith(expect.anything(), true);
    expect(search.end).toHaveBeenCalledTimes(1);
  });

  it('answers with a watermark without waiting for the model or its errors', async () => {
    classifier.activeBackend.mockReturnValue('webgpu');
    search.start.mockResolvedValueOnce({ source: 'synthid', provider: 'google' }).mockResolvedValueOnce({ source: 'watermark', scheme: 'nova-canvas' });
    classifier.scoreImage.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce(new Error('broken model'));
    expect((await run([400, 300], null, true)).verdict).toEqual({ ok: true, score: 1, source: 'synthid', provider: 'google', metadata: 'off' });
    expect((await run([400, 300], null, true)).verdict).toEqual({ ok: true, score: 1, source: 'watermark', scheme: 'nova-canvas', metadata: 'off' });
    expect(search.end).toHaveBeenCalledTimes(2);
  });

  it('looks for a cropped SynthID only in suspicious images', async () => {
    search.findCropped.mockResolvedValue({ source: 'synthid', provider: 'openai' });
    expect((await run([400, 300], null, true)).verdict).toMatchObject({ source: 'model' });
    classifier.scoreImage.mockResolvedValue({ score: 0.6, models: [0.6] });
    expect((await run([400, 300], null, true)).verdict).toMatchObject({ source: 'synthid', provider: 'openai' });
    expect(search.findCropped).toHaveBeenCalledTimes(1);
  });

  it('answers an image with AI metadata at once and holds every other image until it is told to score', async () => {
    metadata.detectAiMetadata.mockReturnValueOnce('comfyui');
    const labeled = send([400, 300], null, false, true);
    const plain = send([400, 300], null, false, true);
    expect(answers()).toEqual([
      { id: labeled, verdict: { ok: true, score: 1, source: 'metadata', reason: 'comfyui' }, backend: 'wasm' },
      { id: plain, held: true, backend: 'wasm' },
    ]);
    await Promise.resolve();
    expect(classifier.scoreImage).not.toHaveBeenCalled();
    scope.onmessage!({ data: { id: plain, command: 'score' } });
    await vi.waitFor(() => expect(answers()).toHaveLength(3));
    expect(answers()[2]).toMatchObject({ id: plain, verdict: { ok: true, source: 'model' } });
  });

  it('forgets a held image that is dropped', async () => {
    const dropped = send([400, 300], null);
    scope.onmessage!({ data: { id: dropped, command: 'drop' } });
    scope.onmessage!({ data: { id: dropped, command: 'score' } });
    await vi.waitFor(() => expect(answers()).toHaveLength(2));
    expect(answers()[1]).toMatchObject({ id: dropped, verdict: { ok: false, error: 'model' } });
    expect(classifier.decodeImage).not.toHaveBeenCalled();
  });

  it('scores a video frame by its video logit without the other checks and reports how long that took, without the time the model needs to load', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    classifier.warmUp.mockImplementationOnce(async () => void now.mockReturnValue(5000));
    classifier.frameLogit.mockImplementationOnce(async () => {
      now.mockReturnValue(5200);
      return 4.2;
    });
    const id = nextId++;
    scope.onmessage!({ data: { id, frame: encoded(1280, 720), task: 'score', extraModel: true } });
    await vi.waitFor(() => expect(answers()).toEqual([{ id, logit: 4.2, ms: 200, backend: 'wasm' }]));
    expect(classifier.warmUp).toHaveBeenLastCalledWith(true);
    expect(classifier.frameLogit).toHaveBeenLastCalledWith(expect.anything(), true);
    expect(classifier.scoreImage).not.toHaveBeenCalled();
    expect(marks.detectVideoMark).not.toHaveBeenCalled();
    expect(search.start).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('answers a video frame without a score when it is too small or the model fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    classifier.frameLogit.mockRejectedValueOnce(new Error('broken model'));
    for (const size of [[16, 16], [1280, 720]] as const) scope.onmessage!({ data: { id: nextId++, frame: encoded(size[0], size[1]), task: 'score' } });
    await vi.waitFor(() => expect(answers()).toHaveLength(2));
    expect(answers().map((answer) => 'logit' in answer && answer.logit)).toEqual([null, null]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it('answers a video frame with the mark it shows, and with none when the check throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    marks.detectVideoMark.mockReturnValueOnce('sora-visible').mockImplementationOnce(() => {
      throw new Error('broken check');
    });
    const [marked, broken] = [nextId++, nextId++];
    for (const id of [marked, broken]) scope.onmessage!({ data: { id, frame: encoded(400, 300), task: 'mark' } });
    await vi.waitFor(() => expect(answers()).toHaveLength(2));
    expect(answers()).toEqual([
      { id: marked, scheme: 'sora-visible', backend: 'wasm' },
      { id: broken, scheme: null, backend: 'wasm' },
    ]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it('answers with a model error when a check throws, and keeps answering afterwards', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    search.start.mockRejectedValueOnce(new Error('broken check'));
    expect((await run([400, 300], null, true)).verdict).toEqual({ ok: false, error: 'model' });
    metadata.detectAiMetadata.mockImplementationOnce(() => {
      throw new Error('broken parser');
    });
    expect((await run([400, 300], null, false, true)).verdict).toEqual({ ok: false, error: 'model' });
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
    expect((await run([400, 300], null, true)).verdict).toMatchObject({ ok: true, source: 'model' });
  });
});
