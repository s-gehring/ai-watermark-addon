import type { WatermarkScheme } from '../shared/messages';

const INTERVAL_MS = 1500;
const MAX_FRAMES = 20;
const NEEDED_HITS = 2;
const SHORT_SIDE = 480;
const JPEG_QUALITY = 0.92;

interface Watched {
  key: string;
  frames: number;
  hits: Map<WatermarkScheme, number>;
  scheme: WatermarkScheme | null;
}

export type FrameCheck = (bytes: ArrayBuffer) => Promise<WatermarkScheme | null>;

export class VideoFrames {
  private readonly active = new Map<HTMLVideoElement, Watched>();
  private readonly known = new WeakMap<HTMLVideoElement, Watched>();
  private timer = 0;

  constructor(
    private readonly check: FrameCheck,
    private readonly onFound: (video: HTMLVideoElement, key: string, scheme: WatermarkScheme) => void,
    private readonly read: (video: HTMLVideoElement) => Promise<ArrayBuffer> = (video) => frameOf(video, SHORT_SIDE, JPEG_QUALITY),
  ) {}

  watch(video: HTMLVideoElement, key: string): void {
    let watched = this.known.get(video);
    if (watched?.key !== key) this.known.set(video, (watched = { key, frames: 0, hits: new Map(), scheme: null }));
    if (watched.scheme) {
      this.onFound(video, key, watched.scheme);
    } else if (watched.frames < MAX_FRAMES) {
      this.active.set(video, watched);
      this.timer ||= window.setInterval(() => this.sample(), INTERVAL_MS);
    }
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

  private sample(): void {
    for (const [video, watched] of this.active) {
      if (!video.isConnected) this.unwatch(video);
      else if (!document.hidden && isPlaying(video)) void this.checkFrame(video, watched);
    }
  }

  private async checkFrame(video: HTMLVideoElement, watched: Watched): Promise<void> {
    if (++watched.frames >= MAX_FRAMES) this.unwatch(video);
    let bytes: ArrayBuffer;
    try {
      bytes = await this.read(video);
    } catch {
      watched.frames = MAX_FRAMES;
      if (this.active.get(video) === watched) this.unwatch(video);
      return;
    }
    const scheme = await this.check(bytes);
    if (!scheme || watched.scheme) return;
    const hits = (watched.hits.get(scheme) ?? 0) + 1;
    watched.hits.set(scheme, hits);
    if (hits < NEEDED_HITS) return;
    watched.scheme = scheme;
    if (this.active.get(video) === watched) this.unwatch(video);
    this.onFound(video, watched.key, scheme);
  }
}

export function isPlaying(video: HTMLVideoElement): boolean {
  return !video.paused && !video.seeking && !video.mediaKeys && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
}

export async function frameOf(video: HTMLVideoElement, shortSide: number, quality: number): Promise<ArrayBuffer> {
  const { videoWidth, videoHeight } = video;
  const scale = Math.min(1, shortSide / Math.min(videoWidth, videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(videoWidth * scale);
  canvas.height = Math.round(videoHeight * scale);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('The frame could not be encoded.');
  return blob.arrayBuffer();
}
