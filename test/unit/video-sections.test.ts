import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoSections } from '../../src/content/video-sections';

type Player = Omit<HTMLVideoElement, 'paused'> & { paused: boolean };

const player = (width = 1280) =>
  ({ isConnected: true, paused: false, seeking: false, mediaKeys: null, readyState: 4, currentTime: 0, clientWidth: width, clientHeight: 720 }) as unknown as Player;

function setup(scoreAt: (position: number) => number | null, wait = 3000) {
  const videos: (Player)[] = [];
  let reading: Player;
  const read = vi.fn(async (video: HTMLVideoElement) => {
    reading = video as Player;
    return new ArrayBuffer(1);
  });
  const score = vi.fn(async () => ({ score: scoreAt(reading.currentTime), wait }));
  const onChange = vi.fn();
  const play = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      for (const video of videos) if (!video.paused) video.currentTime += 1;
      await vi.advanceTimersByTimeAsync(1000);
    }
  };
  const add = (width?: number) => {
    const video = player(width);
    videos.push(video);
    return video;
  };
  return { sections: new VideoSections(score, onChange, read), score, read, onChange, play, add };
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

describe('VideoSections', () => {
  it('marks a suspicious section once its eight frames are scored and takes the mark back after an inconspicuous one', async () => {
    const { sections, score, onChange, play, add } = setup((at) => (at < 26 ? 0.99 : 0.1));
    const video = add();
    sections.watch(video, 'a');
    await play(21);
    expect(score).toHaveBeenCalledTimes(7);
    expect(onChange).not.toHaveBeenCalled();
    await play(3);
    expect(onChange.mock.calls).toEqual([[video, 'a', { score: 0.99, parts: [[0, expect.closeTo(22, 0)]] }]]);
    await play(60);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(video, 'a', null);
  });

  it('goes by the middle of the scores, not by single high ones', async () => {
    const { sections, onChange, play, add } = setup((at) => (at % 12 < 4 ? 1 : 0.9));
    sections.watch(add(), 'a');
    await play(120);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('lists neighbouring suspicious sections as one part', async () => {
    const { sections, onChange, play, add } = setup((at) => (at < 50 ? 0.98 : 0));
    sections.watch(add(), 'a');
    await play(50);
    expect(onChange.mock.lastCall![2].parts).toEqual([[0, expect.closeTo(46, -1)]]);
  });

  it('shows the mark again when the viewer returns to a suspicious part, without scoring it again', async () => {
    const { sections, score, onChange, play, add } = setup((at) => (at < 26 ? 0.99 : 0.1));
    const video = add();
    sections.watch(video, 'a');
    await play(90);
    expect(onChange).toHaveBeenLastCalledWith(video, 'a', null);
    const scored = score.mock.calls.length;
    video.currentTime = 5;
    await play(10);
    expect(onChange.mock.lastCall![2].parts).toHaveLength(1);
    expect(score).toHaveBeenCalledTimes(scored);
  });

  it('does not mix frames from before and after a jump', async () => {
    const { sections, onChange, play, add } = setup((at) => (at < 100 ? 0.99 : 0.1));
    const video = add();
    sections.watch(video, 'a');
    await play(18);
    video.currentTime = 200;
    await play(21);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('judges a short video over several rounds of its loop and then stops scoring', async () => {
    const { sections, score, onChange, play, add } = setup(() => 0.99);
    const video = add();
    sections.watch(video, 'a');
    for (let round = 0; round < 8; round++) {
      video.currentTime = 0;
      await play(8);
    }
    expect(score).toHaveBeenCalledTimes(8);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('waits as long as the background asks for', async () => {
    const { sections, score, play, add } = setup(() => 0, 10_000);
    sections.watch(add(), 'a');
    await play(41);
    expect(score).toHaveBeenCalledTimes(5);
  });

  it('scores only the largest playing video, and none while the page is hidden', async () => {
    const { sections, read, play, add } = setup(() => 0);
    const [small, large] = [add(320), add(1280)];
    sections.watch(small, 'a');
    sections.watch(large, 'b');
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

  it('leaves frames without a score out', async () => {
    let calls = 0;
    const { sections, onChange, play, add } = setup(() => (calls++ % 2 ? null : 0.99));
    sections.watch(add(), 'a');
    await play(40);
    expect(onChange).not.toHaveBeenCalled();
    await play(10);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('starts over for the next video in the same element', async () => {
    const { sections, onChange, play, add } = setup(() => 0.99);
    const video = add();
    sections.watch(video, 'a');
    await play(25);
    sections.unwatch(video);
    video.currentTime = 0;
    sections.watch(video, 'b');
    await play(20);
    expect(onChange).toHaveBeenCalledTimes(1);
    await play(5);
    expect(onChange).toHaveBeenLastCalledWith(video, 'b', expect.anything());
  });

  it('gives up on a video whose frames the page may not read', async () => {
    const { sections, read, score, play, add } = setup(() => 0.99);
    read.mockRejectedValue(new DOMException('tainted', 'SecurityError'));
    sections.watch(add(), 'a');
    await play(30);
    expect(read).toHaveBeenCalledTimes(1);
    expect(score).not.toHaveBeenCalled();
  });
});
