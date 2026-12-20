export type MetadataReason =
  | 'synthid'
  | 'ai-generated'
  | 'ai-edited'
  | 'stable-diffusion'
  | 'comfyui'
  | 'novelai'
  | 'invokeai'
  | 'stability-ai'
  | 'grok'
  | 'ideogram'
  | 'aigc-label'
  | 'civitai'
  | 'reve'
  | 'claude'
  | 'microsoft'
  | 'recraft'
  | 'samsung'
  | 'dreamina';

export type SynthIdProvider = 'google' | 'openai';

export type WatermarkScheme =
  | 'stable-diffusion'
  | 'sdxl'
  | 'flux'
  | 'nova-canvas'
  | 'bytedance'
  | 'gemini-visible'
  | 'kling-visible'
  | 'grok-visible'
  | 'doubao-visible'
  | 'jimeng-visible'
  | 'qwen-visible'
  | 'bing-visible'
  | 'meta-visible'
  | 'dalle-visible'
  | 'sora-visible';

export type ImagePlatform = 'pixiv' | 'deviantart' | 'commons';

export type VideoPlatform = 'youtube' | 'tiktok' | 'instagram' | 'facebook';

export type Platform = ImagePlatform | VideoPlatform;

export type TimeRange = [from: number, to: number];

export type CheckStatus = 'clear' | 'off' | 'skipped';

export type VerdictError = 'fetch' | 'decode' | 'model' | 'unsupported' | 'cancelled';

export type Verdict =
  | { ok: true; score: number; source: 'model'; models: number[]; metadata: CheckStatus; watermark: CheckStatus }
  // frames: score is the share of the watched time with a warning, now the value around the current position, series
  // that value at each scored frame as [time, value]; position and duration in seconds
  | {
      ok: true;
      score: number;
      source: 'frames';
      now: number | null;
      parts: TimeRange[];
      throughout: boolean;
      series: [number, number][];
      position: number;
      duration: number;
      metadata: CheckStatus;
    }
  | { ok: true; score: 1; source: 'platform'; platform: Platform }
  | { ok: true; score: 1; source: 'metadata'; reason: MetadataReason }
  | { ok: true; score: 1; source: 'synthid'; provider: SynthIdProvider; metadata: CheckStatus }
  | { ok: true; score: 1; source: 'watermark'; scheme: WatermarkScheme; metadata: CheckStatus }
  | { ok: false; error: VerdictError };

export interface FrameScore {
  score: number | null;
  wait: number;
}

export interface FrameStats {
  flagged: number;
  possible: number;
  clean: number;
  pending: number;
  failed: number;
}

export type BackgroundRequest =
  | { type: 'classify'; id: number; url: string; page: string; bytes?: ArrayBuffer; original?: string[] }
  | { type: 'out-of-view'; ids: number[] }
  | { type: 'drop-requests' }
  | { type: 'video-label'; url: string }
  | { type: 'video-frame'; bytes: ArrayBuffer }
  | { type: 'video-score'; bytes: ArrayBuffer }
  | { type: 'platform-labels'; platform: 'pixiv' | 'commons'; keys: string[]; page: string }
  | { type: 'page-stats'; stats: FrameStats; initial: boolean };

export type ContentRequest = { type: 'get-status' };

export interface PageStatus {
  active: boolean;
}

export const CANCELLED: Verdict = { ok: false, error: 'cancelled' };

export const EMPTY_STATS: Readonly<FrameStats> = { flagged: 0, possible: 0, clean: 0, pending: 0, failed: 0 };

export function isFlagged(verdict: Verdict, threshold: number): boolean {
  return verdict.ok && (verdict.source !== 'model' || verdict.score >= threshold);
}

export function isPossible(verdict: Verdict, threshold: number, possibleFrom: number | null): boolean {
  return possibleFrom !== null && verdict.ok && verdict.source === 'model' && verdict.score >= possibleFrom && verdict.score < threshold;
}

export function sumStats(all: Iterable<FrameStats>): FrameStats {
  const total = { ...EMPTY_STATS };
  for (const s of all) {
    total.flagged += s.flagged;
    total.possible += s.possible;
    total.clean += s.clean;
    total.pending += s.pending;
    total.failed += s.failed;
  }
  return total;
}

export function checkedCount(stats: FrameStats): number {
  return stats.flagged + stats.possible + stats.clean + stats.failed;
}

export function progressOf(stats: FrameStats): number | null {
  if (stats.pending === 0) return null;
  return checkedCount(stats) / (checkedCount(stats) + stats.pending);
}

export const tabStatsKey = (tabId: number) => `tab:${tabId}`;
