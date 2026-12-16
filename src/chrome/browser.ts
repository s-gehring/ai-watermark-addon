/// <reference lib="esnext.typedarrays" />
import type { BackgroundRequest } from '../shared/messages';
import type { ChromeRequest } from './protocol';

type Listener = (message: unknown, sender: chrome.runtime.MessageSender) => unknown;

const ANSWERED: ReadonlySet<unknown> = new Set<BackgroundRequest['type']>(['classify', 'platform-labels', 'video-label', 'video-frame', 'video-score']);
const START_ENGINE: ChromeRequest = { type: 'start-engine' };

function encode(value: unknown): unknown {
  if (value instanceof ArrayBuffer) return { $bytes: new Uint8Array(value).toBase64() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (!value || typeof value !== 'object') return value;
  const { $bytes } = value as { $bytes?: unknown };
  if (typeof $bytes === 'string') return Uint8Array.fromBase64($bytes).buffer;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

const send = async (message: unknown) => decode(await chrome.runtime.sendMessage(encode(message)));

async function sendMessage(message: unknown): Promise<unknown> {
  if (!ANSWERED.has((message as { type?: unknown } | null)?.type)) return send(message);
  const answer = await send(message).catch(() => undefined);
  if (answer !== undefined) return answer;
  await send(START_ENGINE);
  const retried = await send(message);
  if (retried === undefined) throw new Error('The engine gave no answer.');
  return retried;
}

const adapters = new Map<Listener, chrome.runtime.Listener>();

const onMessage = {
  addListener(listener: Listener): void {
    const adapter: chrome.runtime.Listener = (message, sender, sendResponse) => {
      const answer = listener(decode(message), sender);
      if (!(answer instanceof Promise)) return false;
      answer.then(
        (value) => sendResponse(encode(value)),
        () => sendResponse(),
      );
      return true;
    };
    adapters.set(listener, adapter);
    chrome.runtime.onMessage.addListener(adapter);
  },
  removeListener(listener: Listener): void {
    const adapter = adapters.get(listener);
    if (adapter) chrome.runtime.onMessage.removeListener(adapter);
    adapters.delete(listener);
  },
  hasListener: (listener: Listener) => adapters.has(listener),
};

function member(owner: object, key: PropertyKey): unknown {
  const value: unknown = Reflect.get(owner, key);
  return typeof value === 'function' ? value.bind(owner) : value;
}

if (typeof chrome === 'object' && chrome.runtime?.id) {
  const runtime = new Proxy({}, { get: (_, key) => (key === 'onMessage' ? onMessage : key === 'sendMessage' ? sendMessage : member(chrome.runtime, key)) });
  const api = new Proxy({}, { get: (_, key) => (key === 'runtime' ? runtime : Reflect.get(chrome, key)) });
  Object.defineProperty(globalThis, 'browser', { value: api, configurable: true, writable: true });
}
