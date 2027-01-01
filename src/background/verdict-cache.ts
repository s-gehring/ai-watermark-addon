import { LruCache } from '../shared/lru';
import type { Verdict } from '../shared/messages';
import { mayBeSuspended } from './lifetime';

const STORAGE_KEY = 'verdicts';
const CAPACITY = 2000;
/** Longer keys, such as those of data URLs, are not stored. */
const MAX_STORED_KEY = 2000;
export const SAVE_DELAY_MS = 3000;

/** The verdicts of this browser session. They outlast the suspension of the background page. */
export class VerdictCache {
  private readonly verdicts = new LruCache<string, { verdict: Verdict; isPrivate: boolean }>(CAPACITY);
  private saving = false;
  private readonly stored = mayBeSuspended();

  async load(): Promise<void> {
    if (!this.stored) return;
    const known = await browser.storage.session.get(STORAGE_KEY).catch(() => ({}) as Record<string, unknown>);
    for (const [key, verdict] of (known[STORAGE_KEY] as [string, Verdict][] | undefined) ?? []) this.verdicts.set(key, { verdict, isPrivate: false });
  }

  get(key: string): Verdict | undefined {
    return this.verdicts.get(key)?.verdict;
  }

  /** Verdicts of private windows are never stored. */
  set(key: string, verdict: Verdict, isPrivate: boolean): void {
    this.verdicts.set(key, { verdict, isPrivate });
    if (!this.stored || this.saving || isPrivate) return;
    this.saving = true;
    setTimeout(() => {
      this.saving = false;
      const entries = [...this.verdicts.entries()].flatMap(([key, { verdict, isPrivate }]) => (isPrivate || key.length > MAX_STORED_KEY ? [] : [[key, verdict]]));
      void browser.storage.session.set({ [STORAGE_KEY]: entries }).catch(() => {});
    }, SAVE_DELAY_MS);
  }
}
