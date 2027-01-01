import synthIdConfig from '../../synthid.json';
import type { SynthIdProvider, WatermarkScheme } from '../shared/messages';
import { detectBytedanceWatermark } from './bytedance-watermark';
import { detectInvisibleWatermark } from './invisible-watermark';
import type { PixelImage } from './preprocess';
import {
  detectSynthId,
  searchCroppedSynthId,
  type CropSearchConfig,
  type SpectrumCache,
  type SynthIdDetector,
  type TemplateProvider,
} from './synthid';
import { detectVisibleWatermark } from './visible-watermark';

export type Mark = { source: 'synthid'; provider: SynthIdProvider } | { source: 'watermark'; scheme: WatermarkScheme };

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

/** The watermark checks of one image. */
export class MarkSearch {
  private readonly spectra: SpectrumCache = new Map();

  constructor(private readonly image: PixelImage) {}

  async find(): Promise<Mark | null> {
    const provider = await this.synthId();
    if (provider === 'amazon') return { source: 'watermark', scheme: 'nova-canvas' };
    if (provider) return { source: 'synthid', provider };
    const scheme = detectInvisibleWatermark(this.image) ?? detectBytedanceWatermark(this.image) ?? detectVisibleWatermark(this.image);
    return scheme && { source: 'watermark', scheme };
  }

  /** Looks for SynthID in an image that may have been cropped. It takes longer, so only suspicious images get it. */
  async findCropped(): Promise<Mark | null> {
    try {
      const provider = searchCroppedSynthId(this.image, await loadDetectors(), synthIdConfig.cropSearch as CropSearchConfig, this.spectra);
      return provider && { source: 'synthid', provider };
    } catch (error) {
      console.error('[ai-watermark] SynthID crop search failed', error);
      return null;
    }
  }

  private async synthId(): Promise<TemplateProvider | null> {
    try {
      return detectSynthId(this.image, await loadDetectors(), this.spectra);
    } catch (error) {
      console.error('[ai-watermark] SynthID check failed', error);
      return null;
    }
  }
}
