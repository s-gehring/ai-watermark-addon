export const OFFSCREEN_PAGE = 'offscreen.html';

export type RelayCall = 'runtime.getPlatformInfo' | 'tabs.query' | 'storage.local.get' | 'storage.session.get' | 'storage.session.set';

export type RelayEvent = 'tabs.onRemoved' | 'storage.onChanged';

export type ChromeRequest =
  | { type: 'start-engine' }
  | { type: 'relay'; call: RelayCall; args: unknown[] }
  | { type: 'relay-event'; event: RelayEvent; args: unknown[] };
