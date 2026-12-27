import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import model from '../../model.json';
import { VideoScores, type VideoValue } from '../../src/content/video-scores';

type Player = Omit<HTMLVideoElement, 'paused' | 'videoHeight' | 'currentSrc'> & { paused: boolean; videoHeight: number; currentSrc: string };

const player = (width = 1280) =>
  ({ isConnected: true, paused: false, seeking: false, mediaKeys: null, readyState: 4, currentTime: 0, clientWidth: width, clientHeight: 720, videoWidth: 1280, videoHeight: 720, currentSrc: 'blob:a' }) as unknown as Player;

/** The video logit of a frame that on its own would read as about p. */
const logitOf = (p: number) => {
  const clamped = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  return Math.log(clamped / (1 - clamped)) / model.video.weight;
};

function setup(scoreAt: (position: number) => number | null, wait = 0) {
  const videos: Player[] = [];
  let reading: Player;
  const read = vi.fn(async (video: HTMLVideoElement) => {
    reading = video as Player;
    return new ArrayBuffer(1);
  });
  const score = vi.fn(async () => {
    const p = scoreAt(reading.currentTime);
    return { logit: p === null ? null : logitOf(p), wait };
  });
  const onChange = vi.fn<(video: HTMLVideoElement, key: string, value: VideoValue | 'pending' | null) => void>();
  const play = async (seconds: number) => {
    for (let i = 0; i < seconds * 2; i++) {
      for (const video of videos) if (!video.paused) video.currentTime += 0.5;
      await vi.advanceTimersByTimeAsync(500);
    }
  };
  const add = (width?: number) => {
    const video = player(width);
    videos.push(video);
    return video;
  };
  const values = () => onChange.mock.calls.map(([, , value]) => value).filter((value): value is VideoValue => !!value && value !== 'pending');
  return { scores: new VideoScores(score, onChange, read), score, read, onChange, values, play, add };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('HTMLMediaElement', { HAVE_CURRENT_DATA: 2 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('VideoScores', () => {
  it('shows a value within the first second and never takes it away again', async () => {
    const { scores, onChange, values, play, add } = setup((at) => (at < 60 ? 0.99 : 0.1));
    scores.watch(add(), 'a');
    await play(1);
    expect(onChange.mock.calls.map(([, , value]) => value)).toEqual(['pending', expect.objectContaining({ now: expect.any(Number), sure: false })]);
    await play(150);
    expect(onChange.mock.calls.slice(1).every(([, , value]) => value && value !== 'pending')).toBe(true);
    expect(values().at(-1)!.now).toBeLessThan(0.3);
  });

  it('is sure about the value only from the fourth frame on', async () => {
    const { scores, score, values, play, add } = setup(() => 0.99);
    scores.watch(add(), 'a');
    while (score.mock.calls.length < 3) await play(0.5);
    expect(values().at(-1)).toMatchObject({ sure: false });
    while (score.mock.calls.length < 4) await play(0.5);
    expect(values().at(-1)).toMatchObject({ sure: true, now: expect.closeTo(0.97, 1) });
  });

  it('goes by the middle of the scores, not by single high ones', async () => {
    const { scores, values, play, add } = setup((at) => (at % 15 < 1 ? 1 : 0.6));
    scores.watch(add(), 'a');
    await play(120);
    expect(values().some(({ now, sure }) => sure && now! >= 0.9)).toBe(false);
  });

  it('lets the value fall again once the position has left an AI part, and keeps that part in the series', async () => {
    const { scores, values, play, add } = setup((at) => (at < 40 ? 0.995 : 0.05));
    scores.watch(add(), 'a');
    await play(30);
    expect(values().at(-1)!.now).toBeGreaterThan(0.95);
    await play(90);
    const { now, series } = values().at(-1)!;
    expect(now).toBeLessThan(0.3);
    expect(series.filter(([at]) => at < 30).every(([, value]) => value > 0.9)).toBe(true);
  });

  it('shows as the value now only the frames right around the current position', async () => {
    const { scores, values, play, add } = setup((at) => (at >= 30 ? 0.995 : 0.05));
    scores.watch(add(), 'a');
    await play(29);
    expect(values().at(-1)!.now).toBeLessThan(0.3);
    await play(16);
    expect(values().at(-1)!.now).toBeGreaterThan(0.9);
  });

  it('shows the value of an earlier part again when the viewer returns to it, without scoring it again', async () => {
    const { scores, score, values, play, add } = setup((at) => (at < 40 ? 0.995 : 0.05));
    const video = add();
    scores.watch(video, 'a');
    await play(120);
    const scored = score.mock.calls.length;
    video.currentTime = 10;
    await play(1);
    expect(values().at(-1)!.now).toBeGreaterThan(0.9);
    expect(score).toHaveBeenCalledTimes(scored);
  });

  it('does not mix frames from before and after a jump', async () => {
    const { scores, values, play, add } = setup((at) => (at < 100 ? 0.995 : 0.05));
    const video = add();
    scores.watch(video, 'a');
    await play(20);
    expect(values().at(-1)!.now).toBeGreaterThan(0.9);
    const before = values().length;
    video.currentTime = 200;
    await play(1);
    expect(values()[before]!.now).toBeNull();
    expect(values().at(-1)!.now).toBeLessThan(0.5);
  });

  it('keeps a value per scored frame for the chart and follows the position in chart steps', async () => {
    const { scores, values, play, add } = setup((at) => (at < 20 ? 0.995 : 0.05));
    const video = add();
    Object.assign(video, { duration: 240 });
    scores.watch(video, 'a');
    await play(40);
    const { series, position, duration } = values().at(-1)!;
    expect(duration).toBe(240);
    expect(position % 2).toBe(0);
    expect(Math.abs(position - video.currentTime)).toBeLessThanOrEqual(1);
    expect(series.map(([at]) => at)).toEqual([...series.map(([at]) => at)].sort((a, b) => a - b));
    expect(series.find(([at]) => at < 10)![1]).toBeGreaterThan(0.9);
    expect(series.at(-1)![1]).toBeLessThan(0.3);
  });

  it('stops scoring a short video once its loop is covered', async () => {
    const { scores, score, play, add } = setup(() => 0.99);
    const video = add();
    scores.watch(video, 'a');
    for (let round = 0; round < 20; round++) {
      video.currentTime = 0;
      await play(5);
    }
    expect(score.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('scores the first four frames every second and then every three seconds, or every second with more quality', async () => {
    const performance = setup(() => 0.5);
    performance.scores.level = 'performance';
    performance.scores.watch(performance.add(), 'a');
    await performance.play(4.5);
    expect(performance.score.mock.calls.length).toBe(4);
    await performance.play(5.5);
    expect(performance.score.mock.calls.length).toBeLessThanOrEqual(6);
    const before = performance.score.mock.calls.length;
    await performance.play(60);
    expect(performance.score.mock.calls.length - before).toBeLessThanOrEqual(21);
    const quality = setup(() => 0.5);
    quality.scores.level = 'quality';
    quality.scores.watch(quality.add(), 'a');
    await quality.play(70);
    expect(quality.score.mock.calls.length).toBeGreaterThan(60);
  });

  it('waits as long as the background asks for', async () => {
    const { scores, score, play, add } = setup(() => 0, 10_000);
    scores.watch(add(), 'a');
    await play(39);
    expect(score).toHaveBeenCalledTimes(4);
  });

  it('scores only the largest playing video, and none while the page is hidden', async () => {
    const { scores, read, play, add } = setup(() => 0);
    const [small, large] = [add(320), add(1280)];
    scores.watch(small, 'a');
    scores.watch(large, 'b');
    await play(4);
    expect(read.mock.calls.every(([video]) => video === large)).toBe(true);
    large.paused = true;
    await play(4);
    expect(read).toHaveBeenLastCalledWith(small);
    const reads = read.mock.calls.length;
    vi.stubGlobal('document', { hidden: true });
    await play(10);
    expect(read).toHaveBeenCalledTimes(reads);
  });

  it('starts over for the next video in the same element', async () => {
    const { scores, onChange, play, add } = setup(() => 0.99);
    const video = add();
    scores.watch(video, 'a');
    await play(10);
    scores.unwatch(video);
    video.currentTime = 0;
    onChange.mockClear();
    scores.watch(video, 'b');
    await play(1);
    expect(onChange.mock.calls[0]).toEqual([video, 'b', 'pending']);
    expect(onChange.mock.calls[1]).toEqual([video, 'b', expect.objectContaining({ series: [expect.any(Array)] })]);
  });

  it('checks the next video in the same element at once, without waiting for the answer about the previous one', async () => {
    const { scores, score, onChange, play, add } = setup(() => 0.99);
    let answer: (value: { logit: number; wait: number }) => void = () => {};
    score.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const video = add();
    scores.watch(video, 'a');
    await play(1);
    expect(score).toHaveBeenCalledTimes(1);
    scores.unwatch(video);
    video.currentTime = 0;
    scores.watch(video, 'b');
    await play(1);
    expect(score).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledWith(video, 'b', 'pending');
    expect(onChange).toHaveBeenCalledWith(video, 'b', expect.objectContaining({ series: [expect.any(Array)] }));
    onChange.mockClear();
    answer({ logit: logitOf(0.99), wait: 60_000 });
    await play(3);
    expect(score.mock.calls.length).toBeGreaterThan(3);
    expect(onChange).not.toHaveBeenCalledWith(video, 'a', expect.anything());
  });

  it('does not make the next video wait for the pause of the previous one', async () => {
    const { scores, score, onChange, play, add } = setup(() => 0.99, 60_000);
    const video = add();
    scores.watch(video, 'a');
    await play(5);
    expect(score).toHaveBeenCalledTimes(1);
    scores.unwatch(video);
    video.currentTime = 0;
    onChange.mockClear();
    scores.watch(video, 'b');
    await play(1);
    expect(score).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[0]).toEqual([video, 'b', 'pending']);
  });

  it('does not score a video again when it is played after another one in the same element', async () => {
    const { scores, score, onChange, play, add } = setup(() => 0.99);
    const video = add();
    scores.watch(video, 'a');
    await play(20);
    scores.watch(video, 'b');
    video.currentTime = 0;
    await play(10);
    const scored = score.mock.calls.length;
    scores.watch(video, 'a');
    video.currentTime = 0;
    onChange.mockClear();
    await play(15);
    expect(score).toHaveBeenCalledTimes(scored);
    expect(onChange).toHaveBeenCalledWith(video, 'a', expect.objectContaining({ sure: true }));
  });

  it('shows the last value again when the same video is watched once more', async () => {
    const { scores, onChange, play, add } = setup(() => 0.99);
    const video = add();
    scores.watch(video, 'a');
    await play(10);
    scores.stop();
    onChange.mockClear();
    scores.watch(video, 'a');
    expect(onChange).toHaveBeenCalledWith(video, 'a', expect.objectContaining({ now: expect.any(Number), sure: true }));
  });

  it('waits with the first value until a stream is sharp enough, and keeps the value when it gets blurry later', async () => {
    const { scores, score, onChange, values, play, add } = setup(() => 0.99);
    const video = add();
    video.videoHeight = 144;
    scores.watch(video, 'a');
    await play(10);
    expect(score).not.toHaveBeenCalled();
    expect(onChange.mock.calls).toEqual([[video, 'a', 'pending']]);
    video.videoHeight = 720;
    await play(1);
    expect(values()).toHaveLength(1);
    video.videoHeight = 144;
    await play(10);
    expect(score).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls.slice(1).every(([, , value]) => value && value !== 'pending')).toBe(true);
  });

  it('takes the spinner away from a stream that stays blurry and scores it once it gets sharp', async () => {
    const { scores, score, onChange, values, play, add } = setup(() => 0.99);
    const video = add();
    video.videoHeight = 240;
    scores.watch(video, 'a');
    await play(60);
    expect(score).not.toHaveBeenCalled();
    expect(onChange.mock.calls).toEqual([
      [video, 'a', 'pending'],
      [video, 'a', null],
    ]);
    video.videoHeight = 720;
    await play(1);
    expect(onChange.mock.calls[2]).toEqual([video, 'a', 'pending']);
    expect(values()).toHaveLength(1);
  });

  it('leaves a file that is too small alone', async () => {
    const { scores, onChange, play, add } = setup(() => 0.99);
    const video = add();
    Object.assign(video, { videoHeight: 240, currentSrc: 'https://example.com/small.mp4' });
    scores.watch(video, 'a');
    await play(10);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows nothing for a video whose frames the page may not read', async () => {
    const { scores, read, score, onChange, play, add } = setup(() => 0.99);
    read.mockRejectedValue(new DOMException('tainted', 'SecurityError'));
    scores.watch(add(), 'a');
    await play(30);
    expect(read).toHaveBeenCalledTimes(1);
    expect(score).not.toHaveBeenCalled();
    expect(onChange.mock.calls.every(([, , value]) => value === null)).toBe(true);
  });
});
