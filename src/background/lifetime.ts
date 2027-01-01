/** Firefox suspends the background page after 30 seconds without an event; in Chrome the engine runs in an offscreen page, which stays. */
export const mayBeSuspended = (): boolean => 'getBrowserInfo' in browser.runtime;
