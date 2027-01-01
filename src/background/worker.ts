import modelConfig from '../../model.json';
import { SUBSAMPLED_JPEG_QUALITY } from '../shared/jpeg';
import type { CheckStatus, Verdict, WatermarkScheme } from '../shared/messages';
import { activeBackend, decodeImage, frameLogit, reencodeAsJpeg, scoreImage, warmUp, type Backend, type ModelScore } from './classifier';
import { isLossyWebp } from './format';
import { searchMarks, type RunningSearch } from './marks-pool';
import { detectAiMetadata } from './metadata';
import { couldBeSourceOf, fitWithin, isScorable, scoresVariant, VARIANT_SCORING, type PixelImage } from './preprocess';
import { detectVideoMark } from './video-marks';

export interface Checks {
  checkMetadata: boolean;
  checkWatermark: boolean;
  extraModel: boolean;
}

export interface EncodedImage {
  bytes: ArrayBuffer;
  type: string;
}

export interface WorkerRequest extends Checks, EncodedImage {
  id: number;
  original: EncodedImage | null;
}

export interface FrameRequest {
  id: number;
  frame: EncodedImage;
  task: 'mark' | 'score';
  extraModel?: boolean;
}

export interface TimedScore {
  logit: number | null;
  ms: number;
}

export interface WorkerCommand {
  id: number;
  command: 'score' | 'drop';
}

export type WorkerResponse = { id: number; backend: Backend } & ({ verdict: Verdict } | { held: true } | { scheme: WatermarkScheme | null } | TimedScore);

const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest | FrameRequest | WorkerCommand>) => void) | null;
};
const held = new Map<number, WorkerRequest>();

async function decode({ bytes, type }: EncodedImage): Promise<PixelImage | null> {
  try {
    return await decodeImage(new Blob([bytes], { type }));
  } catch {
    return null;
  }
}

async function modelInput(displayed: EncodedImage, image: PixelImage, source: PixelImage | null): Promise<PixelImage> {
  if (source && scoresVariant(image, source)) {
    const { longestEdge, resample, jpegQuality } = VARIANT_SCORING;
    return reencodeAsJpeg(fitWithin(source, longestEdge, resample), jpegQuality);
  }
  return isLossyWebp(new Uint8Array(displayed.bytes)) ? reencodeAsJpeg(image, SUBSAMPLED_JPEG_QUALITY) : image;
}

async function score(displayed: EncodedImage, original: EncodedImage | null, checks: Checks): Promise<Verdict> {
  const image = await decode(displayed);
  if (!image) return { ok: false, error: 'decode' };
  const decoded = original && (await decode(original));
  const source = decoded && couldBeSourceOf(decoded, image) ? decoded : null;
  const reason = original && source && checks.checkMetadata ? detectAiMetadata(new Uint8Array(original.bytes)) : null;
  if (reason) return { ok: true, score: 1, source: 'metadata', reason };
  const metadata = checks.checkMetadata ? 'clear' : 'off';
  const runModel = async () => scoreImage(await modelInput(displayed, image, source), checks.extraModel);
  const search = checks.checkWatermark ? searchMarks(source ?? image) : null;
  try {
    return await verdictOf(search, isScorable(image) ? runModel : null, metadata);
  } finally {
    search?.end();
  }
}

/** A watermark decides alone. On the GPU the model runs meanwhile; on the CPU it waits, because a watermark saves its much longer run. */
async function verdictOf(search: RunningSearch | null, runModel: (() => Promise<ModelScore>) | null, metadata: CheckStatus): Promise<Verdict> {
  const running = search && runModel && activeBackend() === 'webgpu' ? runModel() : null;
  running?.catch(() => {});
  const mark = await search?.found;
  if (mark) return { ok: true, score: 1, ...mark, metadata };
  if (!runModel) return { ok: false, error: 'unsupported' };
  let scored: ModelScore;
  try {
    scored = await (running ?? runModel());
  } catch (error) {
    console.error('[ai-watermark] inference failed', error);
    return { ok: false, error: 'model' };
  }
  const cropped = scored.score >= modelConfig.cascade.band[0] ? await search?.findCropped() : null;
  if (cropped) return { ok: true, score: 1, ...cropped, metadata };
  return { ok: true, ...scored, source: 'model', metadata, watermark: search ? 'clear' : 'off' };
}

function failed(error: unknown): Verdict {
  console.error('[ai-watermark] check failed', error);
  return { ok: false, error: 'model' };
}

function metadataVerdict(request: WorkerRequest): Verdict | null {
  try {
    const reason = request.checkMetadata ? detectAiMetadata(new Uint8Array(request.bytes)) : null;
    return reason && { ok: true, score: 1, source: 'metadata', reason };
  } catch (error) {
    return failed(error);
  }
}

function accept(request: WorkerRequest): void {
  const verdict = metadataVerdict(request);
  if (verdict) {
    scope.postMessage({ id: request.id, verdict, backend: activeBackend() });
  } else {
    held.set(request.id, request);
    scope.postMessage({ id: request.id, held: true, backend: activeBackend() });
  }
}

async function scoreHeld(id: number): Promise<void> {
  const request = held.get(id);
  held.delete(id);
  const verdict: Verdict = request ? await score(request, request.original, request).catch(failed) : { ok: false, error: 'model' };
  scope.postMessage({ id, verdict, backend: activeBackend() });
}

async function findMark({ id, frame }: FrameRequest): Promise<void> {
  const image = await decode(frame);
  let scheme: WatermarkScheme | null = null;
  try {
    scheme = image && detectVideoMark(image);
  } catch (error) {
    console.error('[ai-watermark] frame check failed', error);
  }
  scope.postMessage({ id, scheme, backend: activeBackend() });
}

async function scoreFrame({ id, frame, extraModel }: FrameRequest): Promise<void> {
  let logit: number | null = null;
  let ms = 0;
  try {
    await warmUp(extraModel);
    const started = performance.now();
    const image = await decode(frame);
    if (image && isScorable(image)) logit = await frameLogit(image, extraModel);
    ms = performance.now() - started;
  } catch (error) {
    console.error('[ai-watermark] frame score failed', error);
  }
  scope.postMessage({ id, logit, ms, backend: activeBackend() });
}

scope.onmessage = ({ data }) => {
  if ('frame' in data) void (data.task === 'mark' ? findMark(data) : scoreFrame(data));
  else if (!('command' in data)) accept(data);
  else if (data.command === 'score') void scoreHeld(data.id);
  else held.delete(data.id);
};
