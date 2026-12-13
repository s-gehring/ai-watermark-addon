import type { FrameScore } from '../shared/messages';
import type { VideoCheck } from '../shared/settings';
import type { TimedScore } from './worker';

export const MIN_INTERVAL_MS = 3000;
export const RETRY_MS = 60_000;

const BUSY_SHARE: Record<VideoCheck, number> = { off: 0, economical: 1 / 8, thorough: 1 / 2 };

export class VideoPace {
  private nextAt = 0;
  private running = false;

  async run(level: VideoCheck, check: () => Promise<TimedScore>): Promise<FrameScore> {
    const share = BUSY_SHARE[level];
    if (!share) return { score: null, wait: RETRY_MS };
    const started = performance.now();
    if (this.running) return { score: null, wait: MIN_INTERVAL_MS };
    if (started < this.nextAt) return { score: null, wait: this.nextAt - started };
    this.running = true;
    try {
      const { score, ms } = await check();
      const pause = score === null ? RETRY_MS : ms / share - ms;
      const now = performance.now();
      this.nextAt = Math.max(started + MIN_INTERVAL_MS, now + pause);
      return { score, wait: this.nextAt - now };
    } finally {
      this.running = false;
    }
  }
}
