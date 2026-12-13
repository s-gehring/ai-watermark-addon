import model from '../../model.json';
import { SUBSAMPLED_JPEG_QUALITY } from '../shared/jpeg';
import type { FrameScore, TimeRange } from '../shared/messages';
import { frameOf, isPlaying } from './video-frames';

const { frames: FRAMES_PER_SECTION, threshold: THRESHOLD } = model.sections;
const TICK_MS = 1000;
const JUMP_S = 30;
const TOLERANCE_S = 3;
const SHORT_SIDE = 720;

interface Section {
  from: number;
  to: number;
  score: number;
}

interface Watched {
  key: string;
  position: number;
  start: number;
  samples: { at: number; score: number }[];
  sections: Section[];
  latest: Section | null;
  shown: string;
  unreadable: boolean;
}

export interface SuspectParts {
  score: number;
  parts: TimeRange[];
}

export class VideoSections {
  private readonly active = new Map<HTMLVideoElement, Watched>();
  private readonly known = new WeakMap<HTMLVideoElement, Watched>();
  private timer = 0;
  private nextCheck = 0;
  private checking = false;

  constructor(
    private readonly score: (bytes: ArrayBuffer) => Promise<FrameScore>,
    private readonly onChange: (video: HTMLVideoElement, key: string, suspect: SuspectParts | null) => void,
    private readonly read: (video: HTMLVideoElement) => Promise<ArrayBuffer> = (video) => frameOf(video, SHORT_SIDE, SUBSAMPLED_JPEG_QUALITY),
  ) {}

  watch(video: HTMLVideoElement, key: string): void {
    let watched = this.known.get(video);
    if (watched?.key !== key) {
      const position = video.currentTime;
      watched = { key, position, start: position, samples: [], sections: [], latest: null, shown: '', unreadable: false };
      this.known.set(video, watched);
    }
    watched.shown = '';
    if (watched.unreadable) return;
    this.active.set(video, watched);
    this.timer ||= window.setInterval(() => this.tick(), TICK_MS);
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
      if (!video.isConnected) {
        this.unwatch(video);
        continue;
      }
      follow(watched, video.currentTime);
      this.show(video, watched);
    }
    if (document.hidden || this.checking || performance.now() < this.nextCheck) return;
    const unchecked = [...this.active].filter(([video, { position, sections }]) => isPlaying(video) && !sections.some((section) => covers(section, position)));
    const [largest] = unchecked.sort(([a], [b]) => areaOf(b) - areaOf(a));
    if (largest) void this.check(...largest);
  }

  private async check(video: HTMLVideoElement, watched: Watched): Promise<void> {
    this.checking = true;
    try {
      const at = video.currentTime;
      const bytes = await this.read(video).catch(() => null);
      if (!bytes) {
        watched.unreadable = true;
        if (this.active.get(video) === watched) this.unwatch(video);
        return;
      }
      const { start } = watched;
      const { score, wait } = await this.score(bytes);
      this.nextCheck = performance.now() + wait;
      if (score === null || watched.start !== start) return;
      watched.samples.push({ at, score });
      if (watched.samples.length < FRAMES_PER_SECTION) return;
      closeSection(watched);
      if (this.active.get(video) === watched) this.show(video, watched);
    } finally {
      this.checking = false;
    }
  }

  private show(video: HTMLVideoElement, watched: Watched): void {
    const suspects = watched.sections.filter(({ score }) => score >= THRESHOLD);
    const here = suspects.find((section) => covers(section, watched.position)) ?? suspects.find((section) => section === watched.latest);
    const suspect = here ? { score: here.score, parts: mergedParts(suspects) } : null;
    const shown = suspect ? JSON.stringify(suspect) : '';
    if (shown === watched.shown) return;
    watched.shown = shown;
    this.onChange(video, watched.key, suspect);
  }
}

function follow(watched: Watched, position: number): void {
  if (Math.abs(position - watched.position) > JUMP_S) {
    watched.samples = [];
    watched.start = position;
    watched.latest = null;
  }
  watched.position = position;
}

function closeSection(watched: Watched): void {
  const times = [watched.start, ...watched.samples.map(({ at }) => at)];
  const scores = watched.samples.map(({ score }) => score);
  watched.latest = { from: Math.min(...times), to: Math.max(...times), score: median(scores) };
  watched.sections.push(watched.latest);
  watched.start = watched.latest.to;
  watched.samples = [];
}

function covers({ from, to }: Section, position: number): boolean {
  return position >= from - TOLERANCE_S && position <= to + TOLERANCE_S;
}

function areaOf(video: HTMLVideoElement): number {
  return video.clientWidth * video.clientHeight;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function mergedParts(sections: Section[]): TimeRange[] {
  const parts: TimeRange[] = [];
  for (const { from, to } of [...sections].sort((a, b) => a.from - b.from)) {
    const last = parts.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else parts.push([from, to]);
  }
  return parts;
}
