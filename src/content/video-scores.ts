import model from '../../model.json';
import { SUBSAMPLED_JPEG_QUALITY } from '../shared/jpeg';
import type { FrameScore, TimeRange } from '../shared/messages';
import type { VideoCheck } from '../shared/settings';
import { frameOf, isPlaying } from './video-frames';

const { calibration, video: config } = model;
const TICK_MS = 500;
const FAST_INTERVAL_MS = 1000;
const INTERVAL_MS: Record<VideoCheck, number> = { off: Infinity, economical: 3000, thorough: 1000 };
const NEARBY_S = 30;
const SHORT_SIDE = 720;

interface Frame {
  at: number;
  logit: number;
}

interface Watched {
  key: string;
  frames: Frame[];
  value: VideoValue | null;
  shown: string;
  unreadable: boolean;
}

export interface VideoValue {
  score: number;
  suspicious: boolean;
  parts: TimeRange[];
}

export class VideoScores {
  private readonly active = new Map<HTMLVideoElement, Watched>();
  private readonly known = new WeakMap<HTMLVideoElement, Watched>();
  private timer = 0;
  private lastCheck = -Infinity;
  private blockedUntil = 0;
  private checking = false;
  level: VideoCheck = 'economical';

  constructor(
    private readonly score: (bytes: ArrayBuffer) => Promise<FrameScore>,
    private readonly onChange: (video: HTMLVideoElement, key: string, value: VideoValue | 'pending' | null) => void,
    private readonly read: (video: HTMLVideoElement) => Promise<ArrayBuffer> = (video) => frameOf(video, SHORT_SIDE, SUBSAMPLED_JPEG_QUALITY),
  ) {}

  watch(video: HTMLVideoElement, key: string): void {
    let watched = this.known.get(video);
    if (watched?.key !== key) this.known.set(video, (watched = { key, frames: [], value: null, shown: '', unreadable: false }));
    watched.shown = '';
    if (watched.unreadable) return;
    this.active.set(video, watched);
    this.timer ||= window.setInterval(() => this.tick(), TICK_MS);
    this.update(video, watched);
  }

  unwatch(video: HTMLVideoElement): void {
    this.active.delete(video);
    if (!this.active.size) this.stop();
  }

  stop(): void {
    this.active.clear();
    clearInterval(this.timer);
    this.timer = 0;
  }

  private tick(): void {
    for (const [video, watched] of this.active) {
      if (video.isConnected) this.update(video, watched);
      else this.unwatch(video);
    }
    if (document.hidden || this.checking) return;
    const [largest] = [...this.active].filter(([video]) => isPlaying(video)).sort(([a], [b]) => areaOf(b) - areaOf(a));
    if (!largest) return;
    const [video, watched] = largest;
    const { currentTime, videoWidth, videoHeight, currentSrc } = video;
    if (Math.min(videoWidth, videoHeight) < config.minShortSide) {
      const mayGetSharper = currentSrc.startsWith('blob:');
      if (mayGetSharper && !watched.value) this.show(video, watched, 'pending');
      return;
    }
    const interval = nearest(watched.frames, currentTime).length < config.frames ? FAST_INTERVAL_MS : INTERVAL_MS[this.level];
    const alreadyScored = watched.frames.some(({ at }) => Math.abs(at - currentTime) * 1000 < interval / 2);
    const now = performance.now();
    if (!alreadyScored && now >= this.blockedUntil && now - this.lastCheck >= interval) void this.check(video, watched);
  }

  private async check(video: HTMLVideoElement, watched: Watched): Promise<void> {
    this.checking = true;
    this.lastCheck = performance.now();
    try {
      const at = video.currentTime;
      const bytes = await this.read(video).catch(() => null);
      if (!bytes) {
        watched.unreadable = true;
        if (this.active.get(video) !== watched) return;
        this.unwatch(video);
        this.show(video, watched, null);
        return;
      }
      if (!watched.value && this.active.get(video) === watched) this.show(video, watched, 'pending');
      const { score, wait } = await this.score(bytes);
      this.blockedUntil = performance.now() + wait;
      if (score === null) return;
      watched.frames.push({ at, logit: modelLogit(score) });
      if (this.active.get(video) === watched) this.update(video, watched);
    } finally {
      this.checking = false;
    }
  }

  private update(video: HTMLVideoElement, watched: Watched): void {
    const frames = nearest(watched.frames, video.currentTime);
    if (frames.length) watched.value = valueOf(frames, watched.value);
    if (watched.value) this.show(video, watched, watched.value);
  }

  private show(video: HTMLVideoElement, watched: Watched, value: VideoValue | 'pending' | null): void {
    const shown = JSON.stringify(value && value !== 'pending' ? { ...value, score: Math.round(value.score * 100) } : value);
    if (shown === watched.shown) return;
    watched.shown = shown;
    this.onChange(video, watched.key, value);
  }
}

function nearest(frames: Frame[], position: number): Frame[] {
  return frames
    .filter(({ at }) => Math.abs(at - position) <= NEARBY_S)
    .sort((a, b) => Math.abs(a.at - position) - Math.abs(b.at - position))
    .slice(0, config.frames);
}

function valueOf(frames: Frame[], previous: VideoValue | null): VideoValue {
  const certainty = frames.length / (frames.length + config.shrinkage);
  const score = sigmoid((config.weight * median(frames.map(({ logit }) => logit)) + config.bias) * certainty);
  const threshold = previous?.suspicious ? config.keepFrom : config.threshold;
  const suspicious = frames.length >= config.minFrames && score >= threshold;
  const parts = previous?.parts ?? [];
  const times = frames.map(({ at }) => at);
  return { score, suspicious, parts: suspicious ? withPart(parts, [Math.min(...times), Math.max(...times)]) : parts };
}

function withPart(parts: TimeRange[], part: TimeRange): TimeRange[] {
  const merged: TimeRange[] = [];
  for (const [from, to] of [...parts, part].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

function modelLogit(score: number): number {
  const clamped = Math.min(Math.max(score, 1e-6), 1 - 1e-6);
  return (Math.log(clamped / (1 - clamped)) - calibration.bias) / calibration.weights[0];
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function areaOf(video: HTMLVideoElement): number {
  return video.clientWidth * video.clientHeight;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
