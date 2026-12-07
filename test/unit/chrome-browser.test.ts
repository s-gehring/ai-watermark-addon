/// <reference lib="esnext.typedarrays" />
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Adapter = (message: unknown, sender: object, sendResponse: (response?: unknown) => void) => boolean;

const VERDICT = { ok: true, score: 1, source: 'metadata', reason: 'comfyui' };

let sendMessage: ReturnType<typeof vi.fn>;
let adapters: Adapter[];

beforeAll(() => {
  if (!Uint8Array.prototype.toBase64) {
    Uint8Array.prototype.toBase64 = function () {
      return Buffer.from(this).toString('base64');
    };
    Uint8Array.fromBase64 = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'));
  }
});

beforeEach(async () => {
  vi.resetModules();
  adapters = [];
  sendMessage = vi.fn();
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'extension',
      sendMessage,
      getURL: (path: string) => `chrome-extension://extension/${path}`,
      onMessage: { addListener: (adapter: Adapter) => adapters.push(adapter), removeListener: vi.fn() },
    },
  });
  await import('../../src/chrome/browser');
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, 'browser');
});

describe('browser on Chrome', () => {
  it('carries image bytes through a message and answers with what the listener resolves to', async () => {
    const listener = vi.fn(async (_message: unknown) => VERDICT);
    browser.runtime.onMessage.addListener(listener);
    sendMessage.mockImplementation(
      (message: unknown) => new Promise((resolve) => adapters[0](JSON.parse(JSON.stringify(message)), {}, resolve)),
    );

    const answer = await browser.runtime.sendMessage({ type: 'classify', url: 'blob:x', bytes: new Uint8Array([1, 2, 255]).buffer });

    expect(answer).toEqual(VERDICT);
    const { bytes } = listener.mock.calls[0][0] as { bytes: ArrayBuffer };
    expect(bytes).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(bytes)]).toEqual([1, 2, 255]);
  });

  it('starts the engine and asks again when a check gets no answer', async () => {
    sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist.')).mockResolvedValueOnce(undefined).mockResolvedValueOnce(VERDICT);

    expect(await browser.runtime.sendMessage({ type: 'classify', url: 'https://a.test/1.jpg' })).toEqual(VERDICT);
    expect(sendMessage.mock.calls.map(([message]) => message.type)).toEqual(['classify', 'start-engine', 'classify']);
  });

  it('fails a check that gets no answer from the started engine either', async () => {
    sendMessage.mockResolvedValue(undefined);

    await expect(browser.runtime.sendMessage({ type: 'classify', url: 'https://a.test/1.jpg' })).rejects.toThrow('no answer');
    expect(sendMessage.mock.calls.map(([message]) => message.type)).toEqual(['classify', 'start-engine', 'classify']);
  });

  it('sends a notice once even when nobody answers it', async () => {
    sendMessage.mockRejectedValue(new Error('The message port closed before a response was received.'));

    await expect(browser.runtime.sendMessage({ type: 'out-of-view', ids: [1] })).rejects.toThrow();
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('leaves the channel closed for a listener that does not answer', () => {
    browser.runtime.onMessage.addListener(() => undefined);
    const sendResponse = vi.fn();

    expect(adapters[0]({ type: 'page-stats' }, {}, sendResponse)).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });
});
