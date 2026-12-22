import model from '../../model.json';
import { CANCELLED, isFlagged, isPossible, type BackgroundRequest, type CheckStatus, type FrameScore, type FrameStats, type MetadataReason, type Verdict, type WatermarkScheme } from '../shared/messages';
import { possibleFrom, type Settings } from '../shared/settings';
import { hasBackgroundImage, imageUrlOf, isLargeEnough, knownOriginals, largerVariantsOf } from './candidates';
import { shadowRootOf } from './dom';
import { BadgeLayer } from './overlay';
import { labelFirst, PlatformLabels } from './platform-labels';
import { VideoFrames } from './video-frames';
import { hasAiLabel, showsAd, videoPlatformOf } from './video-labels';
import { VideoScores, type VideoValue } from './video-scores';

const WATCHED_ATTRIBUTES = ['src', 'srcset', 'style', 'class'];
const OBSERVED: MutationObserverInit = { childList: true, subtree: true, attributes: true, attributeFilter: WATCHED_ATTRIBUTES };
const DISCOVERY_CHUNK = 400;
const LABEL_GRACE_MS = 800;
const OUT_OF_VIEW_DELAY_MS = 100;
const VIDEO_LABEL_DELAY_MS = 250;
const FRAME_RETRY_MS = 60_000;
const LOAD_EVENTS = ['load', 'loadedmetadata'];

export function mayContinue(deadline: IdleDeadline | undefined): boolean {
  return !deadline || deadline.didTimeout || deadline.timeRemaining() > 1;
}

export function outOfView(awaited: ReadonlyMap<string, number>, viewed: Iterable<string | undefined>): number[] {
  const unseen = new Map(awaited);
  for (const url of viewed) {
    if (url !== undefined) unseen.delete(url);
  }
  return [...unseen.values()];
}

export class Scanner {
  private readonly verdicts = new Map<string, Promise<Verdict>>();
  private readonly awaited = new Map<string, number>();
  private reported = new Set<number>();
  private requests = 0;
  private reportTimer = 0;
  private checkedUrl = new WeakMap<Element, string>();
  private readonly inView = new Set<Element>();
  private shadowRoots = new WeakSet<ShadowRoot>();
  private readonly platformLabels = PlatformLabels.forPage((image) => isLargeEnough(image.getBoundingClientRect(), this.settings.minSize));
  private readonly videoPlatform = videoPlatformOf(location.hostname);
  private videoTimer = 0;
  private readonly frames = new VideoFrames(markInFrame, (video, key, scheme) => this.onVideoMark(video, key, scheme));
  private readonly scores = new VideoScores(scoreFrame, (video, key, value) => this.onVideoValue(video, key, value));
  private readonly layer: BadgeLayer;
  private readonly io: IntersectionObserver;
  private readonly mo: MutationObserver;
  private pendingRoots: Element[] = [];
  private discovering = false;

  constructor(
    private settings: Settings,
    private readonly onStats: (stats: FrameStats) => void,
  ) {
    this.layer = new BadgeLayer(
      () => this.onStats(this.layer.stats),
      () => [...this.inView].filter((element) => element instanceof HTMLVideoElement),
    );
    this.io = new IntersectionObserver((entries) => this.onIntersect(entries), { rootMargin: '300px' });
    this.mo = new MutationObserver((records) => this.onMutations(records));
  }

  start(): void {
    const { showScore, showChecked, showVideoChart, threshold, videoCheck } = this.settings;
    this.scores.level = videoCheck;
    this.layer.setOptions({ showScore, showChecked, showVideoChart, threshold, possibleFrom: possibleFrom(this.settings) });
    this.shadowRoots = new WeakSet();
    this.mo.observe(document.documentElement, OBSERVED);
    for (const type of LOAD_EVENTS) document.addEventListener(type, this.onLoad, true);
    addEventListener('resize', this.onResize, { passive: true });
    this.discover(document.documentElement);
  }

  stop(): void {
    this.mo.disconnect();
    this.io.disconnect();
    for (const type of LOAD_EVENTS) document.removeEventListener(type, this.onLoad, true);
    removeEventListener('resize', this.onResize);
    clearTimeout(this.reportTimer);
    this.reportTimer = 0;
    clearTimeout(this.videoTimer);
    this.videoTimer = 0;
    this.frames.stop();
    this.scores.stop();
    this.checkedUrl = new WeakMap();
    this.inView.clear();
    this.pendingRoots = [];
    this.layer.clear();
  }

  restart(settings: Settings): void {
    this.stop();
    if (settings.checkMetadata !== this.settings.checkMetadata || settings.checkWatermark !== this.settings.checkWatermark) {
      this.verdicts.clear();
      this.dropRequests();
    }
    this.settings = settings;
    this.start();
  }

  leave(): void {
    this.stop();
    this.dropRequests();
  }

  private dropRequests(): void {
    if (!this.awaited.size) return;
    for (const url of this.awaited.keys()) this.verdicts.delete(url);
    this.awaited.clear();
    this.reported.clear();
    notify({ type: 'drop-requests' });
  }

  private readonly onLoad = (event: Event) => {
    const { target } = event;
    if ((target instanceof HTMLImageElement || target instanceof HTMLVideoElement) && this.inView.has(target)) this.consider(target);
  };

  private readonly onResize = () => {
    for (const element of this.inView) this.consider(element);
  };

  private onIntersect(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        this.inView.add(entry.target);
        this.consider(entry.target);
      } else {
        this.inView.delete(entry.target);
      }
    }
    this.scheduleReport();
  }

  private scheduleReport(): void {
    if (this.reportTimer || !this.awaited.size) return;
    this.reportTimer = window.setTimeout(() => {
      this.reportTimer = 0;
      if (this.discovering) {
        this.scheduleReport();
        return;
      }
      const ids = outOfView(
        this.awaited,
        Array.from(this.inView, (element) => this.checkedUrl.get(element)),
      );
      if (ids.length === this.reported.size && ids.every((id) => this.reported.has(id))) return;
      this.reported = new Set(ids);
      notify({ type: 'out-of-view', ids });
    }, OUT_OF_VIEW_DELAY_MS);
  }

  private onMutations(records: MutationRecord[]): void {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node instanceof Element) this.discover(node);
        }
      } else if (record.target instanceof Element) {
        const element = record.target;
        if (this.inView.has(element)) {
          this.consider(element);
        } else if (!(element instanceof HTMLImageElement) && this.settings.includeBackgrounds) {
          this.discover(element, false);
        }
      }
    }
    this.scheduleVideoLabels();
    this.layer.scheduleUpdate();
  }

  private scheduleVideoLabels(): void {
    if (!this.videoPlatform || this.videoTimer) return;
    this.videoTimer = window.setTimeout(() => {
      this.videoTimer = 0;
      for (const element of this.inView) {
        if (element instanceof HTMLVideoElement) this.considerVideo(element);
      }
    }, VIDEO_LABEL_DELAY_MS);
  }

  private discover(root: Element, deep = true): void {
    if (deep) {
      this.pendingRoots.push(root);
    } else {
      this.observeIfCandidate(root);
      return;
    }
    if (this.discovering) return;
    this.discovering = true;
    const step = (deadline?: IdleDeadline) => {
      let budget = DISCOVERY_CHUNK;
      while (this.pendingRoots.length && budget > 0 && mayContinue(deadline)) {
        const next = this.pendingRoots.pop()!;
        this.observeIfCandidate(next);
        budget--;
        const shadow = shadowRootOf(next);
        if (shadow) this.watchShadowRoot(shadow);
        for (const parent of shadow ? [shadow, next] : [next]) {
          for (let child = parent.lastElementChild; child; child = child.previousElementSibling) {
            this.pendingRoots.push(child);
          }
        }
      }
      if (this.pendingRoots.length) {
        requestIdleCallback(step, { timeout: 500 });
      } else {
        this.discovering = false;
      }
    };
    step();
  }

  private watchShadowRoot(root: ShadowRoot): void {
    if (this.shadowRoots.has(root)) return;
    this.shadowRoots.add(root);
    this.mo.observe(root, OBSERVED);
    for (const type of LOAD_EVENTS) root.addEventListener(type, this.onLoad, true);
  }

  private observeIfCandidate(element: Element): void {
    if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement) {
      this.io.observe(element);
    } else if (this.settings.includeBackgrounds && hasBackgroundImage(element)) {
      this.io.observe(element);
    }
  }

  private considerVideo(video: HTMLVideoElement): void {
    const url = video.currentSrc;
    if (!url || showsAd(this.videoPlatform, video) || !isLargeEnough(video.getBoundingClientRect(), this.settings.minSize)) {
      this.forget(video);
      return;
    }
    const labeled = this.settings.checkPlatform && this.videoPlatform && hasAiLabel(this.videoPlatform, video) ? this.videoPlatform : null;
    const key = labeled ? `${labeled} ${url}` : url;
    if (this.checkedUrl.get(video) === key) return;
    this.layer.remove(video);
    this.unwatch(video);
    this.checkedUrl.set(video, key);
    if (labeled) {
      this.layer.set(video, { kind: 'ai', verdict: { ok: true, score: 1, source: 'platform', platform: labeled } });
      return;
    }
    if (this.settings.checkWatermark) this.frames.watch(video, key);
    if (this.settings.videoCheck !== 'off') this.scores.watch(video, key);
    if (this.settings.checkMetadata && isDirectFile(url)) {
      void videoLabel(url).then((reason) => {
        if (!reason || this.checkedUrl.get(video) !== key) return;
        this.unwatch(video);
        this.layer.set(video, { kind: 'ai', verdict: { ok: true, score: 1, source: 'metadata', reason } });
      });
    }
  }

  private onVideoMark(video: HTMLVideoElement, key: string, scheme: WatermarkScheme): void {
    if (this.checkedUrl.get(video) !== key) return;
    this.scores.unwatch(video);
    this.layer.set(video, { kind: 'ai', verdict: { ok: true, score: 1, source: 'watermark', scheme, metadata: this.videoMetadata(key) } });
  }

  private onVideoValue(video: HTMLVideoElement, key: string, value: VideoValue | 'pending' | null): void {
    if (this.checkedUrl.get(video) !== key) return;
    if (!value) {
      this.layer.remove(video);
    } else if (value === 'pending' || value.now === null) {
      this.layer.set(video, { kind: 'pending' });
    } else {
      // only the current position counts: "AI?" and "AI" need at least minFrames frames around it
      const { now, sure, ...rest } = value;
      const verdict = { ok: true, source: 'frames', score: now, ...rest, metadata: this.videoMetadata(key) } as const;
      const kind = !sure || now < model.video.threshold ? 'clean' : now < model.video.aiFrom ? 'possible' : 'ai';
      this.layer.set(video, { kind, verdict });
    }
  }

  private videoMetadata(url: string): CheckStatus {
    if (!this.settings.checkMetadata) return 'off';
    return isDirectFile(url) ? 'clear' : 'skipped';
  }

  private unwatch(video: HTMLVideoElement): void {
    this.frames.unwatch(video);
    this.scores.unwatch(video);
  }

  private consider(element: Element): void {
    if (element instanceof HTMLVideoElement) {
      this.considerVideo(element);
      return;
    }
    const url = imageUrlOf(element, this.settings.includeBackgrounds);
    if (!url || !isLargeEnough(element.getBoundingClientRect(), this.settings.minSize)) {
      this.forget(element);
      return;
    }
    if (this.checkedUrl.get(element) === url) return;
    this.checkedUrl.set(element, url);
    this.scheduleReport();
    this.layer.set(element, { kind: 'pending' });
    const label = this.settings.checkPlatform ? (this.platformLabels?.verdictFor(url) ?? null) : null;
    const check = () => (this.checkedUrl.get(element) === url ? this.verdictFor(url, element) : Promise.resolve(CANCELLED));
    labelFirst(label, check, LABEL_GRACE_MS, (verdict) => {
      if (this.checkedUrl.get(element) !== url) return;
      if (!verdict.ok) {
        if (verdict.error === 'cancelled') {
          this.forget(element);
          if (this.inView.has(element)) this.consider(element);
        } else {
          this.layer.set(element, { kind: 'failed', error: verdict.error });
        }
      } else if (verdict.source === 'model' && !isFlagged(verdict, this.settings.threshold)) {
        const possible = isPossible(verdict, this.settings.threshold, possibleFrom(this.settings));
        this.layer.set(element, { kind: possible ? 'possible' : 'clean', verdict });
      } else {
        this.layer.set(element, { kind: 'ai', verdict });
      }
    });
  }

  private forget(element: Element): void {
    if (element instanceof HTMLVideoElement) this.unwatch(element);
    this.checkedUrl.delete(element);
    this.layer.remove(element);
    this.scheduleReport();
  }

  private verdictFor(url: string, element: Element): Promise<Verdict> {
    const known = this.verdicts.get(url);
    if (known) return known;
    const id = this.requests++;
    const wanted = () => this.awaited.get(url) === id;
    const verdict = requestVerdict(id, url, element, this.originalFor(url, element), wanted).then((result) => {
      if (!wanted()) return CANCELLED;
      this.awaited.delete(url);
      this.reported.delete(id);
      const final = result.ok || result.error === 'unsupported' || result.error === 'decode';
      if (!final) this.verdicts.delete(url);
      return result;
    });
    this.verdicts.set(url, verdict);
    this.awaited.set(url, id);
    this.scheduleReport();
    return verdict;
  }

  private originalFor(url: string, element: Element): string[] | undefined {
    const { checkMetadata, checkWatermark } = this.settings;
    if (!(checkMetadata || checkWatermark)) return undefined;
    const originals = element instanceof HTMLImageElement ? largerVariantsOf(element, url) : knownOriginals(url);
    return originals.length ? originals : undefined;
  }
}

async function send(request: BackgroundRequest): Promise<Verdict> {
  try {
    return (await browser.runtime.sendMessage(request)) as Verdict;
  } catch {
    return { ok: false, error: 'model' };
  }
}

async function videoLabel(url: string): Promise<MetadataReason | null> {
  const request: BackgroundRequest = { type: 'video-label', url };
  try {
    return ((await browser.runtime.sendMessage(request)) as MetadataReason | null | undefined) ?? null;
  } catch {
    return null;
  }
}

async function markInFrame(bytes: ArrayBuffer): Promise<WatermarkScheme | null> {
  const request: BackgroundRequest = { type: 'video-frame', bytes };
  try {
    return ((await browser.runtime.sendMessage(request)) as WatermarkScheme | null | undefined) ?? null;
  } catch {
    return null;
  }
}

async function scoreFrame(bytes: ArrayBuffer): Promise<FrameScore> {
  const request: BackgroundRequest = { type: 'video-score', bytes };
  const answer = (await browser.runtime.sendMessage(request).catch(() => undefined)) as FrameScore | undefined;
  return answer ?? { logit: null, wait: FRAME_RETRY_MS };
}

function isDirectFile(url: string): boolean {
  return /^https?:/.test(url);
}

function notify(request: BackgroundRequest): void {
  void browser.runtime.sendMessage(request).catch(() => {});
}

async function requestVerdict(id: number, url: string, element: Element, original: string[] | undefined, wanted: () => boolean): Promise<Verdict> {
  const page = location.href;
  const verdict = url.startsWith('blob:') ? await classifyBlob(id, url, page, wanted) : await send({ type: 'classify', id, url, page, original });
  if (verdict.ok || verdict.error !== 'fetch' || !(element instanceof HTMLImageElement)) return verdict;
  const bytes = await pixelsOf(element);
  if (!wanted()) return CANCELLED;
  return bytes ? send({ type: 'classify', id, url, page, bytes, original }) : verdict;
}

async function classifyBlob(id: number, url: string, page: string, wanted: () => boolean): Promise<Verdict> {
  const bytes = await fetch(url)
    .then((r) => r.arrayBuffer())
    .catch(() => null);
  if (!wanted()) return CANCELLED;
  return bytes ? send({ type: 'classify', id, url, page, bytes }) : { ok: false, error: 'fetch' };
}

async function pixelsOf(image: HTMLImageElement): Promise<ArrayBuffer | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob ? await blob.arrayBuffer() : null;
  } catch {
    return null;
  }
}
