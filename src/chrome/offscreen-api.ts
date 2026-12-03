import type { ChromeRequest, RelayCall, RelayEvent } from './protocol';

type Listener = (...args: unknown[]) => void;

function relayedEvent() {
  const listeners = new Set<Listener>();
  return {
    addListener: (listener: Listener) => void listeners.add(listener),
    removeListener: (listener: Listener) => void listeners.delete(listener),
    hasListener: (listener: Listener) => listeners.has(listener),
    emit: (args: unknown[]) => listeners.forEach((listener) => listener(...args)),
  };
}

const base = browser;
const events: Record<RelayEvent, ReturnType<typeof relayedEvent>> = {
  'tabs.onRemoved': relayedEvent(),
  'storage.onChanged': relayedEvent(),
};

const call =
  (name: RelayCall) =>
  (...args: unknown[]) =>
    base.runtime.sendMessage({ type: 'relay', call: name, args } satisfies ChromeRequest);

base.runtime.onMessage.addListener((message: unknown, sender) => {
  const request = message as ChromeRequest;
  if (request?.type === 'relay-event' && !sender.tab) events[request.event]?.emit(request.args);
  return undefined;
});

const runtime = new Proxy({}, { get: (_, key) => (key === 'getPlatformInfo' ? call('runtime.getPlatformInfo') : Reflect.get(base.runtime, key)) });

const relayed: Record<string, unknown> = {
  runtime,
  tabs: { query: call('tabs.query'), onRemoved: events['tabs.onRemoved'] },
  storage: {
    local: { get: call('storage.local.get') },
    session: { get: call('storage.session.get'), set: call('storage.session.set') },
    onChanged: events['storage.onChanged'],
  },
};

Object.defineProperty(globalThis, 'browser', {
  value: new Proxy({}, { get: (_, key) => (typeof key === 'string' && key in relayed ? relayed[key] : Reflect.get(base, key)) }),
  configurable: true,
  writable: true,
});
