import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarksRequest, MarksResponse } from '../../src/background/marks-worker';
import type { PixelImage } from '../../src/background/preprocess';

const synthid = vi.hoisted(() => ({ detectSynthId: vi.fn(), searchCroppedSynthId: vi.fn() }));
const schemes = vi.hoisted(() => ({ detectInvisibleWatermark: vi.fn(), detectBytedanceWatermark: vi.fn(), detectVisibleWatermark: vi.fn() }));

vi.mock('../../src/background/synthid', () => synthid);
vi.mock('../../src/background/invisible-watermark', () => schemes);
vi.mock('../../src/background/bytedance-watermark', () => schemes);
vi.mock('../../src/background/visible-watermark', () => schemes);

const IMAGE: PixelImage = { width: 1, height: 1, channels: 4, data: [0, 0, 0, 255] };

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('self', { location: { href: 'https://worker.test/worker.js' }, postMessage: vi.fn(), onmessage: null });
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(2)));
  for (const check of [...Object.values(synthid), ...Object.values(schemes)]) check.mockReset().mockReturnValue(null);
});

afterEach(() => vi.unstubAllGlobals());

describe('MarkSearch', () => {
  it('names the mark it finds, SynthID first', async () => {
    const { MarkSearch } = await import('../../src/background/marks');
    const find = () => new MarkSearch(IMAGE).find();
    expect(await find()).toBeNull();
    schemes.detectBytedanceWatermark.mockReturnValue('bytedance');
    schemes.detectVisibleWatermark.mockReturnValue('gemini-visible');
    expect(await find()).toEqual({ source: 'watermark', scheme: 'bytedance' });
    synthid.detectSynthId.mockReturnValueOnce('openai').mockReturnValueOnce('amazon');
    expect(await find()).toEqual({ source: 'synthid', provider: 'openai' });
    expect(await find()).toEqual({ source: 'watermark', scheme: 'nova-canvas' });
  });

  it('goes on without SynthID when that check fails, and uses its spectra again for a cropped image', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { MarkSearch } = await import('../../src/background/marks');
    const search = new MarkSearch(IMAGE);
    synthid.detectSynthId.mockImplementationOnce(() => {
      throw new Error('broken check');
    });
    schemes.detectInvisibleWatermark.mockReturnValue('stable-diffusion');
    expect(await search.find()).toEqual({ source: 'watermark', scheme: 'stable-diffusion' });
    synthid.searchCroppedSynthId.mockReturnValueOnce('google');
    expect(await search.findCropped()).toEqual({ source: 'synthid', provider: 'google' });
    expect(synthid.searchCroppedSynthId.mock.calls[0][3]).toBe(synthid.detectSynthId.mock.calls[0][2]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});

describe('marks worker', () => {
  it('answers every request and forgets an image that has ended', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scope = self as unknown as { postMessage: ReturnType<typeof vi.fn>; onmessage: (event: { data: MarksRequest }) => void };
    await import('../../src/background/marks-worker');
    const answerTo = async (data: MarksRequest): Promise<MarksResponse> => {
      const calls = scope.postMessage.mock.calls.length;
      scope.onmessage({ data });
      await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(calls + 1));
      return scope.postMessage.mock.calls[calls][0];
    };
    synthid.searchCroppedSynthId.mockReturnValue('google');
    expect(await answerTo({ id: 1, task: 'find', image: IMAGE })).toEqual({ id: 1, mark: null });
    expect(await answerTo({ id: 1, task: 'crop' })).toEqual({ id: 1, mark: { source: 'synthid', provider: 'google' } });
    scope.onmessage({ data: { id: 1, task: 'end' } });
    expect(await answerTo({ id: 1, task: 'crop' })).toEqual({ id: 1, mark: null });
    schemes.detectVisibleWatermark.mockImplementationOnce(() => {
      throw new Error('broken check');
    });
    expect(await answerTo({ id: 2, task: 'find', image: IMAGE })).toEqual({ id: 2, failed: true });
    logged.mockRestore();
  });
});

describe('searchMarks', () => {
  class FakeWorker {
    static created: FakeWorker[] = [];
    onmessage: ((event: { data: MarksResponse }) => void) | null = null;
    onerror: ((event: { message: string }) => void) | null = null;
    readonly requests: MarksRequest[] = [];
    readonly terminate = vi.fn();

    constructor(readonly url: URL) {
      FakeWorker.created.push(this);
    }

    postMessage(request: MarksRequest): void {
      this.requests.push(request);
    }
  }

  async function pool(): Promise<typeof import('../../src/background/marks-pool').searchMarks> {
    FakeWorker.created = [];
    vi.stubGlobal('Worker', FakeWorker);
    return (await import('../../src/background/marks-pool')).searchMarks;
  }

  const tasks = () => FakeWorker.created.map(({ requests }) => requests.map(({ task }) => task));

  it('gives images checked at once a worker each, at most two, and uses idle ones again', async () => {
    const searchMarks = await pool();
    searchMarks(IMAGE).end();
    const searches = [searchMarks(IMAGE), searchMarks(IMAGE), searchMarks(IMAGE)];
    expect(tasks()).toEqual([['find', 'end', 'find', 'find'], ['find']]);
    searches[1].end();
    searchMarks(IMAGE);
    expect(tasks()[1]).toEqual(['find', 'end', 'find']);
    expect(String(FakeWorker.created[0].url)).toBe('https://worker.test/marks.js');
  });

  it('ends its workers a while after the last search, but not during one', async () => {
    vi.useFakeTimers();
    try {
      const searchMarks = await pool();
      const { IDLE_MS } = await import('../../src/background/marks-pool');
      searchMarks(IMAGE).end();
      const next = searchMarks(IMAGE);
      vi.advanceTimersByTime(2 * IDLE_MS);
      expect(FakeWorker.created[0].terminate).not.toHaveBeenCalled();
      next.end();
      vi.advanceTimersByTime(IDLE_MS);
      expect(FakeWorker.created[0].terminate).toHaveBeenCalledTimes(1);
      searchMarks(IMAGE);
      expect(FakeWorker.created).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes on the answers of both steps', async () => {
    const search = (await pool())(IMAGE);
    const [worker] = FakeWorker.created;
    const { id } = worker.requests[0];
    worker.onmessage!({ data: { id, mark: null } });
    expect(await search.found).toBeNull();
    const cropped = search.findCropped();
    worker.onmessage!({ data: { id, mark: { source: 'synthid', provider: 'google' } } });
    expect(await cropped).toEqual({ source: 'synthid', provider: 'google' });
  });

  it('fails the searches of a broken worker and replaces it', async () => {
    const searchMarks = await pool();
    const [failed, lost] = [searchMarks(IMAGE), searchMarks(IMAGE)];
    const [first, second] = FakeWorker.created;
    first.onmessage!({ data: { id: first.requests[0].id, failed: true } });
    second.onerror!({ message: 'out of memory' });
    await expect(failed.found).rejects.toThrow('the watermark check failed');
    await expect(lost.found).rejects.toThrow('out of memory');
    expect(second.terminate).toHaveBeenCalledTimes(1);
    searchMarks(IMAGE);
    expect(FakeWorker.created).toHaveLength(3);
  });
});
