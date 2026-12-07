import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/background/tab-stats', () => ({ trackTabStats: () => {} }));

type Listener = (message: unknown, sender: object) => Promise<unknown> | undefined;

const OFFSCREEN_URL = 'chrome-extension://extension/offscreen.html';

let contexts: object[];
let finishLoading: () => void;
let failLoading: (error: Error) => void;
let onMessage: Listener;
let createDocument: ReturnType<typeof vi.fn>;

const event = () => ({ addListener: vi.fn() });
const startEngine = () => onMessage({ type: 'start-engine' }, {})!;

async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve));
  return done;
}

beforeEach(async () => {
  vi.resetModules();
  contexts = [];
  createDocument = vi.fn(() => {
    contexts.push({ documentUrl: OFFSCREEN_URL });
    return new Promise<void>((resolve, reject) => {
      finishLoading = resolve;
      failLoading = reject;
    });
  });
  const runtime = {
    getURL: (path: string) => `chrome-extension://extension/${path}`,
    getContexts: vi.fn(async () => [...contexts]),
    onMessage: { addListener: (listener: Listener) => (onMessage = listener) },
    onStartup: event(),
    onInstalled: event(),
  };
  vi.stubGlobal('chrome', { runtime, offscreen: { createDocument } });
  vi.stubGlobal('browser', { runtime, tabs: { onRemoved: event() }, storage: { onChanged: event() } });
  await import('../../src/chrome/service-worker');
  await vi.waitFor(() => expect(createDocument).toHaveBeenCalled());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('service worker on Chrome', () => {
  it('reports the engine as started only once the offscreen document has loaded, not while it is merely listed', async () => {
    const started = startEngine();
    expect(await settled(started)).toBe(false);

    finishLoading();
    expect(await settled(started)).toBe(true);
    expect(createDocument).toHaveBeenCalledTimes(1);
  });

  it('opens no second offscreen document while one is open', async () => {
    finishLoading();
    await startEngine();
    await startEngine();

    expect(createDocument).toHaveBeenCalledTimes(1);
  });

  it('opens a new offscreen document after the first one failed to load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    failLoading(new Error('crashed'));
    contexts = [];
    await startEngine();
    const again = startEngine();
    await vi.waitFor(() => expect(createDocument).toHaveBeenCalledTimes(2));
    finishLoading();
    await again;

    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});
