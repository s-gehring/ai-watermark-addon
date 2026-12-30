import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BURST_MS, BUSY_WAIT_MS, MAX_EXTRA_MS, RETRY_MS, VideoPace } from '../../src/background/video-pace';

const taking = (ms: number, logit: number | null = 0.5) =>
  vi.fn(async (_extraModel: boolean) => {
    vi.advanceTimersByTime(ms);
    return { logit, ms };
  });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('VideoPace', () => {
  it.each([
    ['performance', 1 / 8],
    ['quality', 1 / 2],
  ] as const)('%s: computes at most its share of the time after the first burst', async (level, share) => {
    const pace = new VideoPace();
    const check = taking(650);
    const started = performance.now();
    const minutes = 10;
    while (performance.now() - started < minutes * 60_000) {
      const { wait } = await pace.run(level, check);
      vi.advanceTimersByTime(wait);
    }
    const busy = check.mock.calls.length * 650;
    expect(busy).toBeLessThanOrEqual(minutes * 60_000 * share + BURST_MS + 650);
    expect(busy).toBeGreaterThan(minutes * 60_000 * share * 0.95);
  });

  it('lets the first frames of a video through without a pause', async () => {
    const pace = new VideoPace();
    for (let frame = 0; frame < 4; frame++) expect(await pace.run('performance', taking(650))).toEqual({ logit: 0.5, wait: 0 });
    expect((await pace.run('performance', taking(650))).wait).toBeGreaterThan(1000);
  });

  it('refuses a frame while the time used so far is not made up for, whichever page it comes from', async () => {
    const pace = new VideoPace();
    const { wait } = await pace.run('performance', taking(BURST_MS + 1000));
    const early = taking(100);
    expect((await pace.run('performance', early)).logit).toBeNull();
    expect(early).not.toHaveBeenCalled();
    vi.advanceTimersByTime(wait + 1);
    expect(await pace.run('performance', early)).toMatchObject({ logit: 0.5 });
  });

  it('refuses a second frame while one is being checked', async () => {
    const pace = new VideoPace();
    let finish = (_: { logit: number; ms: number }) => {};
    const first = pace.run('performance', () => new Promise((resolve) => (finish = resolve)));
    expect(await pace.run('performance', taking(1))).toEqual({ logit: null, wait: BUSY_WAIT_MS });
    finish({ logit: 0.2, ms: 10 });
    expect(await first).toMatchObject({ logit: 0.2 });
  });

  it('waits a minute after a frame that could not be scored', async () => {
    expect(await new VideoPace().run('quality', taking(10, null))).toEqual({ logit: null, wait: RETRY_MS });
  });

  it('asks for the extra model only for quality, and no longer once it was too slow twice in a row', async () => {
    const asked = async (pace: VideoPace, level: 'quality' | 'performance', times: number[]) => {
      const seen: unknown[] = [];
      for (const ms of times) {
        const check = taking(ms);
        const { wait } = await pace.run(level, check);
        seen.push(...check.mock.calls.flat());
        vi.advanceTimersByTime(wait);
      }
      return seen;
    };
    const slow = MAX_EXTRA_MS + 1;
    expect(await asked(new VideoPace(), 'performance', [100])).toEqual([false]);
    expect(await asked(new VideoPace(), 'quality', [slow, 100, slow, slow, 100, 100])).toEqual([true, true, true, true, false, false]);
  });

  it('checks nothing when switched off', async () => {
    const check = taking(1);
    expect((await new VideoPace().run('off', check)).logit).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
