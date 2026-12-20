import model from '../../model.json';
import { SUBSAMPLED_JPEG_QUALITY } from '../shared/jpeg';
import type { FrameScore } from '../shared/messages';
import type { VideoCheck } from '../shared/settings';
import { frameOf, isPlaying } from './video-frames';

const { calibration, video: config } = model;
const TICK_MS = 500;
const FAST_INTERVAL_MS = 1000;
const INTERVAL_MS: Record<VideoCheck, number> = { off: Infinity, economical: 3000, thorough: 1000 };
const NOW_FRAMES = 4;
const NOW_S = 15;
/** How long a stream that is too blurry may play with a spinner before the badge waits without one. */
const SHARPER_WAIT_MS = 10_000;
const SHORT_SIDE = 720;
const CHART_STEPS = 120;
const REMEMBERED = 20;

interface Frame {
  at: number;
  logit: number;
}

interface Watched {
  key: string;
  frames: Frame[];
  series: [number, number][];
  value: VideoValue | null;
  shown: string;
  unreadable: boolean;
  /** Milliseconds played so far while too blurry to score. */
  blurryMs: number;
}

export interface VideoValue {
  /** AI probability around the current position, from the nearest few frames; null without frames near it. */
  now: number | null;
  /** The value rests on at least minFrames frames. */
  sure: boolean;
  /** The value around each scored frame, as [time, value], sorted by time. */
  series: [number, number][];
  /** Current position and length of the video in seconds, rounded to a chart step. */
  position: number;
  duration: number;
}

export class VideoScores {
  private readonly active = new Map<HTMLVideoElement, Watched>();
  /** The frames of the last few videos by key, so that a video that is played again is not scored again. */
  private readonly known = new Map<string, Watched>();
  private timer = 0;
  private lastCheck = -Infinity;
  private blockedUntil = 0;
  /** The video whose frame is being scored, and the one whose answer set the pause. */
  private checking: Watched | null = null;
  private lastChecked: Watched | null = null;
  level: VideoCheck = 'economical';

  constructor(
    private readonly score: (bytes: ArrayBuffer) => Promise<FrameScore>,
    private readonly onChange: (video: HTMLVideoElement, key: string, value: VideoValue | 'pending' | null) => void,
    private readonly read: (video: HTMLVideoElement) => Promise<ArrayBuffer> = (video) => frameOf(video, SHORT_SIDE, SUBSAMPLED_JPEG_QUALITY),
  ) {}

  watch(video: HTMLVideoElement, key: string): void {
    let watched = this.known.get(key);
    if (watched) this.known.delete(key);
    else watched = { key, frames: [], series: [], value: null, shown: '', unreadable: false, blurryMs: 0 };
    this.known.set(key, watched);
    if (this.known.size > REMEMBERED) this.known.delete(this.known.keys().next().value!);
    watched.shown = '';
    if (watched.unreadable) return;
    this.active.set(video, watched);
    this.timer ||= window.setInterval(() => this.tick(), TICK_MS);
    this.update(video, watched);
  }

  unwatch(video: HTMLVideoElement): void {
    const watched = this.active.get(video);
    this.active.delete(video);
    if (watched === this.lastChecked) this.release();
    if (!this.active.size) this.stop();
  }

  stop(): void {
    this.active.clear();
    this.release();
    clearInterval(this.timer);
    this.timer = 0;
  }

  /** A video that is no longer watched neither waits for its answer nor holds back the next one with its pause. */
  private release(): void {
    this.checking = null;
    this.lastChecked = null;
    this.blockedUntil = 0;
    this.lastCheck = -Infinity;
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
      // a stream may get sharper; a spinner shows that for a while, but not for a stream that stays blurry
      const mayGetSharper = currentSrc.startsWith('blob:');
      if (mayGetSharper && !watched.value) {
        watched.blurryMs += TICK_MS;
        this.show(video, watched, watched.blurryMs <= SHARPER_WAIT_MS ? 'pending' : null);
      }
      return;
    }
    // every second until the value for the current position has its frames, then at the pace of the setting
    const interval = around(watched.frames, currentTime, NOW_FRAMES, NOW_S).length < NOW_FRAMES ? FAST_INTERVAL_MS : INTERVAL_MS[this.level];
    const alreadyScored = watched.frames.some(({ at }) => Math.abs(at - currentTime) * 1000 <= interval / 2);
    const now = performance.now();
    if (!alreadyScored && now >= this.blockedUntil && now - this.lastCheck >= interval) void this.check(video, watched);
  }

  private async check(video: HTMLVideoElement, watched: Watched): Promise<void> {
    this.checking = this.lastChecked = watched;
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
      if (this.lastChecked === watched) this.blockedUntil = performance.now() + wait;
      if (score === null) return;
      insert(watched.frames, { at, logit: modelLogit(score) });
      watched.series = seriesOf(watched.frames);
      if (this.active.get(video) === watched) this.update(video, watched);
    } finally {
      if (this.checking === watched) this.checking = null;
    }
  }

  private update(video: HTMLVideoElement, watched: Watched): void {
    const { frames, series } = watched;
    if (!frames.length) return;
    const { currentTime } = video;
    const near = around(frames, currentTime, NOW_FRAMES, NOW_S);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Math.max(currentTime, frames.at(-1)!.at);
    const step = Math.max(1, duration / CHART_STEPS);
    const position = Math.round(currentTime / step) * step;
    watched.value = { now: near.length ? valueOf(near) : null, sure: near.length >= config.minFrames, series, position, duration };
    this.show(video, watched, watched.value);
  }

  private show(video: HTMLVideoElement, watched: Watched, value: VideoValue | 'pending' | null): void {
    const percent = (score: number | null) => (score === null ? null : Math.round(score * 100));
    const shown =
      value && value !== 'pending'
        ? [value.series.length, percent(value.now), value.sure, value.position, Math.round(value.duration)].join()
        : String(value);
    if (shown === watched.shown) return;
    watched.shown = shown;
    this.onChange(video, watched.key, value);
  }
}

/** Inserts a frame into frames sorted by time. */
function insert(frames: Frame[], frame: Frame): void {
  frames.splice(firstFrom(frames, frame.at), 0, frame);
}

function firstFrom(frames: Frame[], position: number): number {
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (frames[middle].at < position) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Up to count frames nearest to position and at most within seconds away, from frames sorted by time. */
function around(frames: Frame[], position: number, count: number, within: number): Frame[] {
  const found: Frame[] = [];
  let after = firstFrom(frames, position);
  let before = after - 1;
  while (found.length < count) {
    const early = before >= 0 ? position - frames[before].at : Infinity;
    const late = after < frames.length ? frames[after].at - position : Infinity;
    if (Math.min(early, late) > within) break;
    found.push(early <= late ? frames[before--] : frames[after++]);
  }
  return found;
}

function valueOf(frames: Frame[]): number {
  const certainty = frames.length / (frames.length + config.shrinkage);
  return sigmoid((config.weight * median(frames.map(({ logit }) => logit)) + config.bias) * certainty);
}

/** The value that the current position had at each frame, for the chart. */
function seriesOf(frames: Frame[]): [number, number][] {
  return frames.map(({ at }) => [at, valueOf(around(frames, at, NOW_FRAMES, NOW_S))]);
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
