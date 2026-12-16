import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BURST_MS, BUSY_WAIT_MS, RETRY_MS, VideoPace } from '../../src/background/video-pace';

const taking = (ms: number, score: number | null = 0.5) =>
  vi.fn(async () => {
    vi.advanceTimersByTime(ms);
    return { score, ms };
  });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('VideoPace', () => {
  it.each([
    ['economical', 1 / 8],
    ['thorough', 1 / 2],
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
    for (let frame = 0; frame < 4; frame++) expect(await pace.run('economical', taking(650))).toEqual({ score: 0.5, wait: 0 });
    expect((await pace.run('economical', taking(650))).wait).toBeGreaterThan(1000);
  });

  it('refuses a frame while the time used so far is not made up for, whichever page it comes from', async () => {
    const pace = new VideoPace();
    const { wait } = await pace.run('economical', taking(BURST_MS + 1000));
    const early = taking(100);
    expect((await pace.run('economical', early)).score).toBeNull();
    expect(early).not.toHaveBeenCalled();
    vi.advanceTimersByTime(wait + 1);
    expect(await pace.run('economical', early)).toMatchObject({ score: 0.5 });
  });

  it('refuses a second frame while one is being checked', async () => {
    const pace = new VideoPace();
    let finish = (_: { score: number; ms: number }) => {};
    const first = pace.run('economical', () => new Promise((resolve) => (finish = resolve)));
    expect(await pace.run('economical', taking(1))).toEqual({ score: null, wait: BUSY_WAIT_MS });
    finish({ score: 0.2, ms: 10 });
    expect(await first).toMatchObject({ score: 0.2 });
  });

  it('waits a minute after a frame that could not be scored', async () => {
    expect(await new VideoPace().run('thorough', taking(10, null))).toEqual({ score: null, wait: RETRY_MS });
  });

  it('checks nothing when switched off', async () => {
    const check = taking(1);
    expect((await new VideoPace().run('off', check)).score).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
