import { trackTabStats } from '../background/tab-stats';
import { OFFSCREEN_PAGE, type ChromeRequest, type RelayCall, type RelayEvent } from './protocol';

const RELAYS: Record<RelayCall, (...args: any[]) => Promise<unknown>> = {
  'runtime.getPlatformInfo': () => browser.runtime.getPlatformInfo(),
  'tabs.query': (query) => browser.tabs.query(query),
  'storage.local.get': (keys) => browser.storage.local.get(keys),
  'storage.session.get': (keys) => browser.storage.session.get(keys),
  'storage.session.set': (items) => browser.storage.session.set(items),
};

let starting: Promise<void> | null = null;

async function openOffscreenPage(): Promise<void> {
  const url = browser.runtime.getURL(OFFSCREEN_PAGE);
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (open.length) return;
  await chrome.offscreen.createDocument({ url: OFFSCREEN_PAGE, reasons: ['WORKERS'], justification: 'Runs the image checks in a web worker.' });
}

function startEngine(): Promise<void> {
  starting ??= openOffscreenPage()
    .catch((error) => console.error('[ai-watermark] offscreen document failed', error))
    .finally(() => (starting = null));
  return starting;
}

function emit(event: RelayEvent, args: unknown[]): void {
  void browser.runtime.sendMessage({ type: 'relay-event', event, args } satisfies ChromeRequest).catch(() => {});
}

trackTabStats();

browser.tabs.onRemoved.addListener((...args) => emit('tabs.onRemoved', args));
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') emit('storage.onChanged', [changes, area]);
});

browser.runtime.onMessage.addListener((message: unknown, sender) => {
  const request = message as ChromeRequest;
  if (request?.type === 'start-engine') return startEngine();
  if (request?.type === 'relay' && sender.url === browser.runtime.getURL(OFFSCREEN_PAGE)) return RELAYS[request.call]?.(...request.args);
  return undefined;
});

chrome.runtime.onStartup.addListener(() => void startEngine());
chrome.runtime.onInstalled.addListener(() => void startEngine());
void startEngine();
