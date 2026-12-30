import type { FrameScore } from '../shared/messages';
import type { VideoCheck } from '../shared/settings';
import type { TimedScore } from './worker';

export const BURST_MS = 2500;
export const BUSY_WAIT_MS = 1000;
export const RETRY_MS = 60_000;
/** Slower than this, the extra model does not get the four frames within 15 s that the value of a position needs. */
export const MAX_EXTRA_MS = 2000;
const SLOW_FRAMES = 2;

const BUSY_SHARE: Record<VideoCheck, number> = { off: 0, performance: 1 / 8, quality: 1 / 2 };

export class VideoPace {
  private credit = BURST_MS;
  private refilledAt = 0;
  private running = false;
  /** Frames in a row for which the extra model took too long; after a few, the main model scores the frames. */
  private slow = 0;

  async run(level: VideoCheck, check: (extraModel: boolean) => Promise<TimedScore>): Promise<FrameScore> {
    const share = BUSY_SHARE[level];
    if (!share) return { logit: null, wait: RETRY_MS };
    if (this.running) return { logit: null, wait: BUSY_WAIT_MS };
    this.refill(share);
    if (this.credit < 0) return { logit: null, wait: -this.credit / share };
    this.running = true;
    try {
      const extraModel = level === 'quality' && this.slow < SLOW_FRAMES;
      const { logit, ms } = await check(extraModel);
      if (extraModel) this.slow = ms > MAX_EXTRA_MS ? this.slow + 1 : 0;
      this.refill(share);
      this.credit = logit === null ? -RETRY_MS * share : this.credit - ms;
      return { logit, wait: Math.max(0, -this.credit / share) };
    } finally {
      this.running = false;
    }
  }

  private refill(share: number): void {
    const now = performance.now();
    this.credit = Math.min(BURST_MS, this.credit + (now - this.refilledAt) * share);
    this.refilledAt = now;
  }
}
