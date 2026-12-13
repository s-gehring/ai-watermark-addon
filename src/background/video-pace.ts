import type { FrameScore } from '../shared/messages';
import type { VideoCheck } from '../shared/settings';
import type { TimedScore } from './worker';

export const BURST_MS = 2500;
export const BUSY_WAIT_MS = 1000;
export const RETRY_MS = 60_000;

const BUSY_SHARE: Record<VideoCheck, number> = { off: 0, economical: 1 / 8, thorough: 1 / 2 };

export class VideoPace {
  private credit = BURST_MS;
  private refilledAt = 0;
  private running = false;

  async run(level: VideoCheck, check: () => Promise<TimedScore>): Promise<FrameScore> {
    const share = BUSY_SHARE[level];
    if (!share) return { score: null, wait: RETRY_MS };
    if (this.running) return { score: null, wait: BUSY_WAIT_MS };
    this.refill(share);
    if (this.credit < 0) return { score: null, wait: -this.credit / share };
    this.running = true;
    try {
      const { score, ms } = await check();
      this.refill(share);
      this.credit = score === null ? -RETRY_MS * share : this.credit - ms;
      return { score, wait: Math.max(0, -this.credit / share) };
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
