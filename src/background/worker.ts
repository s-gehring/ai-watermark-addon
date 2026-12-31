import modelConfig from '../../model.json';
import synthIdConfig from '../../synthid.json';
import { SUBSAMPLED_JPEG_QUALITY } from '../shared/jpeg';
import type { SynthIdProvider, Verdict, WatermarkScheme } from '../shared/messages';
import { activeBackend, decodeImage, frameLogit, reencodeAsJpeg, scoreImage, warmUp, type Backend } from './classifier';
import { detectBytedanceWatermark } from './bytedance-watermark';
import { detectInvisibleWatermark } from './invisible-watermark';
import { isLossyWebp } from './format';
import { detectAiMetadata } from './metadata';
import { couldBeSourceOf, fitWithin, isScorable, scoresVariant, VARIANT_SCORING, type PixelImage } from './preprocess';
import {
  detectSynthId,
  searchCroppedSynthId,
  type CropSearchConfig,
  type SpectrumCache,
  type SynthIdDetector,
  type TemplateProvider,
} from './synthid';
import { detectVideoMark } from './video-marks';
import { detectVisibleWatermark } from './visible-watermark';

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
let detectors: Promise<SynthIdDetector[]> | null = null;

async function loadDetector(entry: (typeof synthIdConfig.templates)[number]): Promise<SynthIdDetector> {
  const res = await fetch(new URL(`synthid-templates/${entry.file}`, self.location.href));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const count = bytes.length / 2;
  return {
    provider: entry.provider as TemplateProvider,
    threshold: entry.threshold,
    prescreen: entry.prescreen,
    cropSearch: entry.cropSearch,
    size: entry.size,
    weightScale: entry.weightScale,
    minChannelStd: entry.minChannelStd,
    weights: bytes.subarray(0, count),
    phases: bytes.subarray(count),
  };
}

function loadDetectors(): Promise<SynthIdDetector[]> {
  detectors ??= Promise.all(synthIdConfig.templates.map(loadDetector)).catch((error) => {
    detectors = null;
    throw error;
  });
  return detectors;
}

async function findSynthId(image: PixelImage, spectra: SpectrumCache): Promise<TemplateProvider | null> {
  try {
    return detectSynthId(image, await loadDetectors(), spectra);
  } catch (error) {
    console.error('[ai-watermark] SynthID check failed', error);
    return null;
  }
}

async function findCroppedSynthId(image: PixelImage, spectra: SpectrumCache): Promise<SynthIdProvider | null> {
  try {
    return searchCroppedSynthId(image, await loadDetectors(), synthIdConfig.cropSearch as CropSearchConfig, spectra);
  } catch (error) {
    console.error('[ai-watermark] SynthID crop search failed', error);
    return null;
  }
}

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

/** Lets the model start its next run on the GPU before a check keeps this thread busy. */
const letModelGoOn = () => new Promise<void>((resolve) => setTimeout(resolve));

async function score(displayed: EncodedImage, original: EncodedImage | null, checks: Checks): Promise<Verdict> {
  const image = await decode(displayed);
  if (!image) return { ok: false, error: 'decode' };
  const decoded = original && (await decode(original));
  const source = decoded && couldBeSourceOf(decoded, image) ? decoded : null;
  const reason = original && source && checks.checkMetadata ? detectAiMetadata(new Uint8Array(original.bytes)) : null;
  if (reason) return { ok: true, score: 1, source: 'metadata', reason };
  const metadata = checks.checkMetadata ? 'clear' : 'off';
  const target = source ?? image;
  const spectra: SpectrumCache = new Map();
  const runModel = (input: PixelImage) => scoreImage(input, checks.extraModel);
  // On the GPU the model leaves this thread idle, so the watermark checks run meanwhile.
  const alongside = checks.checkWatermark && isScorable(image) && activeBackend() === 'webgpu';
  const running = alongside ? runModel(await modelInput(displayed, image, source)) : null;
  running?.catch(() => {});
  if (running) await letModelGoOn();
  const provider = checks.checkWatermark ? await findSynthId(target, spectra) : null;
  if (provider === 'amazon') return { ok: true, score: 1, source: 'watermark', scheme: 'nova-canvas', metadata };
  if (provider) return { ok: true, score: 1, source: 'synthid', provider, metadata };
  if (running) await letModelGoOn();
  const scheme = checks.checkWatermark
    ? (detectInvisibleWatermark(target) ?? detectBytedanceWatermark(target) ?? detectVisibleWatermark(target))
    : null;
  if (scheme) return { ok: true, score: 1, source: 'watermark', scheme, metadata };
  if (!isScorable(image)) return { ok: false, error: 'unsupported' };
  let scored: Awaited<ReturnType<typeof scoreImage>>;
  try {
    scored = await (running ?? runModel(await modelInput(displayed, image, source)));
  } catch (error) {
    console.error('[ai-watermark] inference failed', error);
    return { ok: false, error: 'model' };
  }
  if (!checks.checkWatermark) return { ok: true, ...scored, source: 'model', metadata, watermark: 'off' };
  const cropped = scored.score >= modelConfig.cascade.band[0] ? await findCroppedSynthId(target, spectra) : null;
  if (cropped) return { ok: true, score: 1, source: 'synthid', provider: cropped, metadata };
  return { ok: true, ...scored, source: 'model', metadata, watermark: 'clear' };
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
