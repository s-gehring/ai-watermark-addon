import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatermarkScheme } from '../../src/shared/messages';
import { VideoFrames } from '../../src/content/video-frames';

const playing = () => ({ isConnected: true, paused: false, seeking: false, mediaKeys: null, readyState: 4 }) as unknown as HTMLVideoElement;

function setup(answers: (WatermarkScheme | null)[], read = async () => new ArrayBuffer(1)) {
  const check = vi.fn(async () => answers.shift() ?? null);
  const onFound = vi.fn();
  return { frames: new VideoFrames(check, onFound, read), check, onFound };
}

const play = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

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

describe('VideoFrames', () => {
  it('reports a mark once two frames show it, and then stops reading frames', async () => {
    const { frames, check, onFound } = setup([null, 'sora-visible', null, 'sora-visible', 'sora-visible']);
    const video = playing();
    frames.watch(video, 'a');
    await play(5);
    expect(onFound).not.toHaveBeenCalled();
    await play(60);
    expect(onFound.mock.calls).toEqual([[video, 'a', 'sora-visible']]);
    expect(check).toHaveBeenCalledTimes(4);
  });

  it('does not add up different marks', async () => {
    const { frames, onFound } = setup(['sora-visible', 'gemini-visible']);
    frames.watch(playing(), 'a');
    await play(60);
    expect(onFound).not.toHaveBeenCalled();
  });

  it('gives up after 20 frames, also when the video is watched again', async () => {
    const { frames, check } = setup([]);
    const video = playing();
    frames.watch(video, 'a');
    await play(60);
    frames.watch(video, 'a');
    await play(60);
    expect(check).toHaveBeenCalledTimes(20);
  });

  it('reports a known mark at once when the same video comes back, but not for the next video in the element', async () => {
    const { frames, onFound } = setup(['sora-visible', 'sora-visible']);
    const video = playing();
    frames.watch(video, 'a');
    await play(5);
    frames.unwatch(video);
    frames.watch(video, 'a');
    expect(onFound).toHaveBeenCalledTimes(2);
    frames.watch(video, 'b');
    await play(60);
    expect(onFound).toHaveBeenCalledTimes(2);
  });

  it('reads no frames while the video is paused or the page is hidden', async () => {
    const { frames, check } = setup([]);
    const video = playing() as { paused: boolean } & HTMLVideoElement;
    video.paused = true;
    frames.watch(video, 'a');
    await play(10);
    video.paused = false;
    vi.stubGlobal('document', { hidden: true });
    await play(10);
    expect(check).not.toHaveBeenCalled();
    vi.stubGlobal('document', { hidden: false });
    await play(2);
    expect(check).toHaveBeenCalled();
  });

  it('gives up on a video whose frames the page may not read', async () => {
    const read = vi.fn(async () => {
      throw new DOMException('tainted', 'SecurityError');
    });
    const { frames, check } = setup([], read);
    frames.watch(playing(), 'a');
    await play(60);
    expect(read).toHaveBeenCalledTimes(1);
    expect(check).not.toHaveBeenCalled();
  });
});
