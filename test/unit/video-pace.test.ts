import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_INTERVAL_MS, RETRY_MS, VideoPace } from '../../src/background/video-pace';

const taking = (ms: number, score: number | null = 0.5) =>
  vi.fn(async () => {
    vi.advanceTimersByTime(ms);
    return { score, ms };
  });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('VideoPace', () => {
  it.each([
    ['economical', 2000, 14_000],
    ['economical', 100, MIN_INTERVAL_MS - 100],
    ['thorough', 2000, 2000],
    ['thorough', 100, MIN_INTERVAL_MS - 100],
  ] as const)('%s: after a check of %i ms waits %i ms', async (level, ms, wait) => {
    expect(await new VideoPace().run(level, taking(ms))).toEqual({ score: 0.5, wait });
  });

  it('refuses a frame that comes too early, whichever page it comes from', async () => {
    const pace = new VideoPace();
    await pace.run('economical', taking(1000));
    vi.advanceTimersByTime(3000);
    const early = taking(1000);
    expect(await pace.run('economical', early)).toEqual({ score: null, wait: 4000 });
    expect(early).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(await pace.run('economical', early)).toMatchObject({ score: 0.5 });
  });

  it('refuses a second frame while one is being checked', async () => {
    const pace = new VideoPace();
    let finish = (_: { score: number; ms: number }) => {};
    const first = pace.run('economical', () => new Promise((resolve) => (finish = resolve)));
    expect(await pace.run('economical', taking(1))).toEqual({ score: null, wait: MIN_INTERVAL_MS });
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
