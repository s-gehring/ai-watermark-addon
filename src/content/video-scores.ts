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
const NOW_FRAMES = 4;
const NOW_S = 15;
const HALF_GAP_S = 1.5;
const SHORT_SIDE = 720;
const CHART_STEPS = 120;
const THROUGHOUT_SHARE = 0.8;
const THROUGHOUT_S = 60;

interface Frame {
  at: number;
  logit: number;
  /** Once a frame had a warning it keeps it, so that a part with a warning stays in the list and in the share. */
  warned?: boolean;
}

interface Watched {
  key: string;
  frames: Frame[];
  summary: Summary;
  value: VideoValue | null;
  shown: string;
  unreadable: boolean;
}

export interface VideoValue {
  /** AI probability around the current position, from the nearest few frames; null without frames near it. */
  now: number | null;
  /** Share of the watched time with a warning. */
  share: number;
  /** Watched parts with a warning. */
  parts: TimeRange[];
  /** Most of the watched time has a warning, over at least a minute or most of a shorter video. */
  throughout: boolean;
  /** The value around each scored frame, as [time, value], sorted by time. */
  series: [number, number][];
  /** Current position and length of the video in seconds, rounded to a chart step. */
  position: number;
  duration: number;
}

type Summary = Pick<VideoValue, 'share' | 'parts' | 'series'> & { seconds: number };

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
    if (watched?.key !== key) this.known.set(video, (watched = { key, frames: [], summary: { share: 0, parts: [], series: [], seconds: 0 }, value: null, shown: '', unreadable: false }));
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
    // every second until the value for the current position has its frames, then at the pace of the setting
    const interval = around(watched.frames, currentTime, NOW_FRAMES, NOW_S).length < NOW_FRAMES ? FAST_INTERVAL_MS : INTERVAL_MS[this.level];
    const alreadyScored = watched.frames.some(({ at }) => Math.abs(at - currentTime) * 1000 <= interval / 2);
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
      insert(watched.frames, { at, logit: modelLogit(score) });
      watched.summary = summaryOf(watched.frames);
      if (this.active.get(video) === watched) this.update(video, watched);
    } finally {
      this.checking = false;
    }
  }

  private update(video: HTMLVideoElement, watched: Watched): void {
    const { frames } = watched;
    const { seconds, ...summary } = watched.summary;
    if (!frames.length) return;
    const { currentTime } = video;
    const near = around(frames, currentTime, NOW_FRAMES, NOW_S);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Math.max(currentTime, frames.at(-1)!.at);
    const step = Math.max(1, duration / CHART_STEPS);
    const throughout = summary.share >= THROUGHOUT_SHARE && seconds >= Math.min(THROUGHOUT_S, THROUGHOUT_SHARE * duration);
    watched.value = { now: near.length ? valueOf(near) : null, ...summary, throughout, position: Math.round(currentTime / step) * step, duration };
    this.show(video, watched, watched.value);
  }

  private show(video: HTMLVideoElement, watched: Watched, value: VideoValue | 'pending' | null): void {
    const percent = (score: number | null) => (score === null ? null : Math.round(score * 100));
    const shown =
      value && value !== 'pending'
        ? [value.series.length, percent(value.now), percent(value.share), value.parts.length, value.throughout, value.position, Math.round(value.duration)].join()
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

/**
 * A frame gets a warning once at least minFrames of the frames around it give a value from the threshold on. Each frame
 * stands for the time up to halfway to its neighbours, at most HALF_GAP_S on each side, so that dense checks after a
 * jump do not weigh more than the sparse ones while the video plays on. The series holds the value that the current
 * position had at each frame.
 */
function summaryOf(frames: Frame[]): Summary {
  let watched = 0;
  let warned = 0;
  const parts: TimeRange[] = [];
  const series: [number, number][] = frames.map(({ at }) => [at, valueOf(around(frames, at, NOW_FRAMES, NOW_S))]);
  frames.forEach((frame, index) => {
    const { at } = frame;
    const previous = index > 0 ? (at - frames[index - 1].at) / 2 : Infinity;
    const next = index < frames.length - 1 ? (frames[index + 1].at - at) / 2 : Infinity;
    const from = at - Math.min(previous === Infinity ? next : previous, HALF_GAP_S);
    const to = at + Math.min(next === Infinity ? previous : next, HALF_GAP_S);
    const span = to - from;
    watched += span;
    if (!frame.warned) {
      const near = around(frames, at, config.frames, NEARBY_S);
      frame.warned = near.length >= config.minFrames && valueOf(near) >= config.threshold;
    }
    if (!frame.warned) return;
    warned += span;
    const last = parts.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else parts.push([Math.max(0, from), to]);
  });
  return { share: watched ? warned / watched : 0, parts, series, seconds: watched };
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
