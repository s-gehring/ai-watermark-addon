import model from '../../model.json';
import { EMPTY_STATS, type CheckStatus, type FrameStats, type Platform, type TimeRange, type Verdict, type VerdictError, type WatermarkScheme } from '../shared/messages';
import { composedContains, LAYER_TAG, parentOf, styleOf } from './dom';

const INSET = 6;
const GAP = 6;
const MARGIN = 8;
const CLOSE_DELAY = 200;
const QUIET_AFTER_MS = 3000;
const STILL_OVERLAP = 0.7;
const SVG_NS = 'http://www.w3.org/2000/svg';

const STYLE = `
:host { all: initial; }
.layer { position: absolute; top: 0; left: 0; z-index: 2147483647; width: 0; height: 0; overflow: visible; pointer-events: none; }
.layer.fixed { position: fixed; }
.badge {
  position: absolute; top: 0; left: 0;
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  box-sizing: border-box; height: 22px; border-radius: 999px;
  color: #fff; border: 1px solid rgba(255, 255, 255, 0.45);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  font: 700 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.02em;
  white-space: nowrap; cursor: pointer; pointer-events: auto; user-select: none;
}
.badge[hidden] { display: none; }
.ai { padding: 0 8px; background: rgba(91, 33, 182, 0.92); }
.possible {
  padding: 0 8px; background: rgba(24, 24, 27, 0.7); color: #ddd6fe;
  border: 1px dashed rgba(196, 181, 253, 0.85); box-shadow: none; font-weight: 600;
}
.clean, .pending, .failed { width: 22px; }
.clean { background: rgba(21, 128, 61, 0.88); }
.failed { background: rgba(82, 82, 91, 0.85); font-size: 12px; }
.pending { background: rgba(24, 24, 27, 0.6); }
.score { font-weight: 500; opacity: 0.85; }
.badge.video {
  max-width: 160px; height: 20px; border-top: 0; border-radius: 0 0 9px 9px; overflow: hidden;
  transition: max-width 0.25s, height 0.25s, background 0.25s, opacity 0.25s;
}
.badge.video.quiet {
  max-width: 36px; height: 4px; padding: 0; border: 0; border-radius: 0 0 4px 4px;
  background: #8b5cf6; color: transparent; opacity: 0.8; box-shadow: none; pointer-events: none;
}
.badge.video.live { width: auto; max-width: 200px; min-width: 22px; padding: 0 8px; font-variant-numeric: tabular-nums; }
.badge.video.live.clean, .badge.video.live.pending { background: rgba(24, 24, 27, 0.7); }
.badge.video.live.quiet { max-width: 200px; height: 16px; padding: 0 6px; border-radius: 0 0 7px 7px; color: #fff; font-size: 10px; opacity: 0.75; }
.badge.video.live.possible { background: rgba(91, 33, 182, 0.85); color: #fff; }
.chart { flex: none; width: 64px; height: 14px; margin-left: 2px; border-radius: 2px; background: rgba(255, 255, 255, 0.15); }
.badge.video.live.quiet .chart { width: 52px; height: 11px; }
.spinner {
  width: 10px; height: 10px; border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3); border-top-color: #fff;
  animation: spin 0.9s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .badge.video { transition: none; } .spinner { animation: none; border-color: #fff; opacity: 0.7; } }
.details {
  position: absolute; top: 0; left: 0;
  box-sizing: border-box; width: 300px; max-width: calc(100vw - ${2 * MARGIN}px);
  padding: 10px 12px; border-radius: 10px;
  background: rgba(24, 24, 27, 0.96); color: #f4f4f5;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  font: 400 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  text-align: left; cursor: default; pointer-events: auto; user-select: text;
}
.details[hidden] { display: none; }
.title { margin-bottom: 8px; font-size: 13px; font-weight: 700; }
.checks { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.check { display: grid; grid-template-columns: 8px 1fr auto; column-gap: 8px; align-items: baseline; }
.dot { width: 8px; height: 8px; border-radius: 50%; align-self: center; }
.hit .dot { background: #a78bfa; }
.maybe .dot { box-sizing: border-box; border: 2px solid #a78bfa; }
.clear .dot { background: #4ade80; }
.off .dot { background: #71717a; }
.value { text-align: right; font-variant-numeric: tabular-nums; }
.off .value, .note { color: #a1a1aa; }
.check > .note, .models { grid-column: 2 / -1; }
.models { display: grid; grid-template-columns: 1fr 48px auto; gap: 4px 8px; align-items: center; margin-top: 4px; }
.models > .note { grid-column: 1 / -1; }
.bar { position: relative; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.15); }
.bar > span { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 2px; background: #e4e4e7; }
.bar::after { content: ""; position: absolute; top: -2px; bottom: -2px; left: var(--threshold); width: 1px; background: #fbbf24; }
.bar.tiered::before { content: ""; position: absolute; z-index: 1; top: -2px; bottom: -2px; left: var(--possible); width: 1px; background: #a78bfa; }
.hint { margin-top: 10px; }
`;

type OkVerdict = Extract<Verdict, { ok: true }>;
type ModelVerdict = Extract<Verdict, { ok: true; source: 'model' }>;

type FramesVerdict = Extract<Verdict, { ok: true; source: 'frames' }>;

export type BadgeState =
  | { kind: 'pending' }
  | { kind: 'ai'; verdict: OkVerdict }
  | { kind: 'possible'; verdict: ModelVerdict | FramesVerdict }
  | { kind: 'clean'; verdict: ModelVerdict | FramesVerdict }
  | { kind: 'failed'; error: Exclude<VerdictError, 'cancelled'> };

export interface DisplayOptions {
  showScore: boolean;
  showChecked: boolean;
  threshold: number;
  possibleFrom: number | null;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Badge {
  node: HTMLElement;
  state: BadgeState;
  dismissed: boolean;
  box: Box | null;
  loudUntil: number;
}

export class BadgeLayer {
  private readonly host = document.createElement(LAYER_TAG);
  private readonly page: HTMLElement;
  private readonly screen: HTMLElement;
  private readonly details: HTMLElement;
  private readonly badges = new Map<Element, Badge>();
  private options: DisplayOptions = { showScore: true, showChecked: true, threshold: model.threshold, possibleFrom: null };
  private open: Element | null = null;
  private closeTimer = 0;
  private frame = 0;

  constructor(
    private readonly onChange: () => void,
    private readonly videos: () => HTMLVideoElement[],
  ) {
    const shadow = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.page = text('div', 'layer');
    this.screen = text('div', 'layer fixed');
    this.details = text('div', 'details');
    this.details.hidden = true;
    this.details.addEventListener('pointerenter', () => clearTimeout(this.closeTimer));
    this.details.addEventListener('pointerleave', () => this.scheduleClose());
    this.page.append(this.details);
    shadow.append(style, this.page, this.screen);
    for (const type of ['click', 'pointerdown', 'mousedown']) {
      for (const layer of [this.page, this.screen]) layer.addEventListener(type, (event) => event.stopPropagation());
    }

    const schedule = () => this.scheduleUpdate();
    addEventListener('scroll', schedule, { capture: true, passive: true });
    addEventListener('resize', schedule, { passive: true });
    for (const type of ['pointermove', 'pointerdown'] as const) addEventListener(type, this.onPointer, { capture: true, passive: true });
    for (const type of ['play', 'pause']) document.addEventListener(type, schedule, true);
    document.addEventListener('fullscreenchange', schedule);
    setInterval(() => this.badges.size && this.scheduleUpdate(), 750);
  }

  get stats(): FrameStats {
    const stats = { ...EMPTY_STATS };
    for (const { state } of this.badges.values()) {
      if (state.kind === 'ai') stats.flagged++;
      else stats[state.kind]++;
    }
    return stats;
  }

  setOptions(options: DisplayOptions): void {
    this.options = options;
    for (const badge of this.badges.values()) render(badge, options);
    this.renderDetails();
    this.scheduleUpdate();
  }

  set(element: Element, state: BadgeState): void {
    let badge = this.badges.get(element);
    if (!badge) {
      const node = document.createElement('div');
      node.setAttribute('role', 'button');
      badge = { node, state, dismissed: false, box: null, loudUntil: 0 };
      const created = badge;
      node.addEventListener('click', (event) => {
        event.preventDefault();
        this.close();
        created.dismissed = true;
        node.hidden = true;
      });
      node.addEventListener('pointerenter', () => this.show(element));
      node.addEventListener('pointerleave', () => this.scheduleClose());
      this.place(node, this.page);
      this.badges.set(element, badge);
    }
    if (!(isLive(element, badge.state) && isLive(element, state))) badge.dismissed = false;
    badge.state = state;
    render(badge, this.options);
    if (element === this.open) this.renderDetails();
    this.onChange();
    this.scheduleUpdate();
  }

  remove(element: Element): void {
    const badge = this.badges.get(element);
    if (!badge) return;
    if (element === this.open) this.close();
    badge.node.remove();
    this.badges.delete(element);
    this.onChange();
  }

  clear(): void {
    for (const element of [...this.badges.keys()]) this.remove(element);
  }

  scheduleUpdate(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  private readonly onPointer = ({ clientX, clientY }: PointerEvent) => {
    for (const [element, badge] of this.badges) {
      const { box } = badge;
      if (!(element instanceof HTMLVideoElement) || !box) continue;
      if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) continue;
      badge.loudUntil = performance.now() + QUIET_AFTER_MS;
      if (badge.node.classList.contains('quiet')) this.scheduleUpdate();
    }
  };

  private show(element: Element): void {
    clearTimeout(this.closeTimer);
    const badge = this.badges.get(element);
    if (!badge || this.open === element) return;
    this.open = element;
    this.renderDetails();
    this.details.hidden = false;
    this.placeDetails(badge.node);
  }

  private place(node: HTMLElement, layer: HTMLElement): void {
    if (node.parentElement !== layer) layer.insertBefore(node, this.details.parentElement === layer ? this.details : null);
  }

  private scheduleClose(): void {
    clearTimeout(this.closeTimer);
    this.closeTimer = window.setTimeout(() => this.close(), CLOSE_DELAY);
  }

  private close(): void {
    clearTimeout(this.closeTimer);
    this.open = null;
    this.details.hidden = true;
  }

  private renderDetails(): void {
    const badge = this.open && this.badges.get(this.open);
    if (!badge) return;
    const hint = text('div', 'note hint', browser.i18n.getMessage('tooltipDismiss'));
    this.details.replaceChildren(...detailsContent(badge.state, this.options), hint);
  }

  private placeDetails(anchor: HTMLElement): void {
    const layer = anchor.parentElement!;
    if (this.details.parentElement !== layer) layer.append(this.details);
    const origin = layer.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || innerWidth;
    const viewportHeight = document.documentElement.clientHeight || innerHeight;
    const badge = anchor.getBoundingClientRect();
    const width = this.details.offsetWidth;
    const height = this.details.offsetHeight;
    const x = Math.min(Math.max(badge.right - width, MARGIN), viewportWidth - width - MARGIN);
    const below = badge.bottom + GAP;
    const y = below + height <= viewportHeight - MARGIN ? below : Math.max(badge.top - GAP - height, MARGIN);
    this.details.style.transform = `translate(${Math.round(x - origin.left)}px, ${Math.round(y - origin.top)}px)`;
  }

  private update(): void {
    if (!this.host.isConnected) document.documentElement.append(this.host);
    const viewportWidth = document.documentElement.clientWidth || innerWidth;
    const viewportHeight = document.documentElement.clientHeight || innerHeight;
    const videoBoxes = this.videos().map((video) => video.getBoundingClientRect());
    const origins = new Map([this.page, this.screen].map((layer) => [layer, layer.getBoundingClientRect()]));
    for (const [element, badge] of [...this.badges]) {
      if (!element.isConnected) {
        this.remove(element);
        continue;
      }
      if (badge.dismissed || !isDisplayed(badge.state, this.options)) continue;
      if (document.fullscreenElement) {
        badge.node.hidden = true;
        badge.box = null;
        continue;
      }
      const width = badge.node.offsetWidth || 40;
      const height = badge.node.offsetHeight || 22;
      const clip = visibleBox(element, viewportWidth, viewportHeight);
      const box = clip?.box;
      const video = element instanceof HTMLVideoElement ? element : null;
      const x = !box ? 0 : box.right - INSET - width;
      const y = !box ? 0 : video ? box.top : box.top + INSET;
      const visible =
        !!box &&
        box.right - box.left >= width + 2 * INSET &&
        box.bottom - box.top >= height + 2 * INSET &&
        isRendered(element) &&
        (!!video || !isStillOf(element.getBoundingClientRect(), videoBoxes)) &&
        !this.isCovered(element, x + width / 2, y + height / 2);
      badge.node.hidden = !visible;
      if (visible && !badge.box) badge.loudUntil = performance.now() + QUIET_AFTER_MS;
      badge.box = visible ? box : null;
      if (!visible || !clip) continue;
      const layer = clip.fixed ? this.screen : this.page;
      const origin = origins.get(layer)!;
      this.place(badge.node, layer);
      const left = video ? x + width : x;
      badge.node.style.transform = `translate(${Math.round(left - origin.left)}px, ${Math.round(y - origin.top)}px)${video ? ' translateX(-100%)' : ''}`;
      badge.node.classList.toggle('video', !!video);
      badge.node.classList.toggle('live', isLive(element, badge.state));
      if (video) badge.node.classList.toggle('quiet', !video.paused && element !== this.open && performance.now() > badge.loudUntil);
    }
    const open = this.open && this.badges.get(this.open);
    if (open && open.node.hidden) this.close();
    else if (open) this.placeDetails(open.node);
  }

  private isCovered(element: Element, x: number, y: number): boolean {
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit === this.host) continue;
      if (composedContains(hit, element) || composedContains(element, hit)) return false;
      for (let node: Element | null = hit; node && !composedContains(node, element); node = parentOf(node)) {
        const position = styleOf(node)?.position;
        if (position === 'fixed' || position === 'sticky') return true;
      }
    }
    return false;
  }
}

function visibleBox(element: Element, viewportWidth: number, viewportHeight: number): { box: Box; fixed: boolean } | null {
  const rect = element.getBoundingClientRect();
  if (rect.bottom < -viewportHeight || rect.top > 2 * viewportHeight) return null;
  const box: Box = {
    left: Math.max(rect.left, 0),
    top: rect.top,
    right: Math.min(rect.right, viewportWidth),
    bottom: rect.bottom,
  };
  let fixed = false;
  for (let node = parentOf(element); node && node !== document.body; node = parentOf(node)) {
    if (box.right <= box.left || box.bottom <= box.top) return null;
    const style = styleOf(node);
    if (!style) return null;
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      const clip = node.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        box.left = Math.max(box.left, clip.left);
        box.right = Math.min(box.right, clip.right);
      }
      if (style.overflowY !== 'visible') {
        box.top = Math.max(box.top, clip.top);
        box.bottom = Math.min(box.bottom, clip.bottom);
      }
    }
    if (style.position === 'fixed') {
      fixed = true;
      box.top = Math.max(box.top, 0);
      box.bottom = Math.min(box.bottom, viewportHeight);
      break;
    }
  }
  return box.right > box.left && box.bottom > box.top ? { box, fixed } : null;
}

function isStillOf(image: Box, videos: Box[]): boolean {
  const area = ({ left, top, right, bottom }: Box) => Math.max(right - left, 0) * Math.max(bottom - top, 0);
  return videos.some((video) => {
    const shared = area({
      left: Math.max(image.left, video.left),
      top: Math.max(image.top, video.top),
      right: Math.min(image.right, video.right),
      bottom: Math.min(image.bottom, video.bottom),
    });
    return shared > 0 && shared / (area(image) + area(video) - shared) >= STILL_OVERLAP;
  });
}

function isLive(element: Element, state: BadgeState): boolean {
  return element instanceof HTMLVideoElement && (state.kind === 'pending' || ('verdict' in state && state.verdict.source === 'frames'));
}

function isDisplayed(state: BadgeState, options: DisplayOptions): boolean {
  return state.kind === 'ai' || state.kind === 'possible' || options.showChecked;
}

function isRendered(element: Element): boolean {
  if (typeof element.checkVisibility !== 'function') return true;
  const painted = element instanceof HTMLVideoElement ? parentOf(element) : element;
  return element.checkVisibility({ visibilityProperty: true }) && (painted?.checkVisibility({ opacityProperty: true }) ?? true);
}

const VIDEO_LOOKS = ['video', 'live', 'quiet'];

function render(badge: Badge, options: DisplayOptions): void {
  const { node, state } = badge;
  node.className = ['badge', state.kind, ...VIDEO_LOOKS.filter((look) => node.classList.contains(look))].join(' ');
  node.hidden = badge.dismissed || !isDisplayed(state, options);
  switch (state.kind) {
    case 'ai':
      node.replaceChildren(aiLabel(state.verdict, options.showScore));
      break;
    case 'possible':
      node.replaceChildren(state.verdict.source === 'frames' ? videoLabel(state.verdict) : aiLabel(state.verdict, options.showScore, 'AI?'), ...chart(state.verdict, options));
      break;
    case 'clean':
      node.replaceChildren(checkMark(), ...chart(state.verdict, options));
      break;
    case 'pending': {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      node.replaceChildren(spinner);
      break;
    }
    case 'failed':
      node.replaceChildren('?');
      break;
  }
}

function videoLabel(verdict: FramesVerdict): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const span = document.createElement('span');
  span.className = 'score';
  span.textContent = browser.i18n.getMessage(verdict.throughout ? 'badgeVideoThroughout' : 'badgeVideoParts');
  fragment.append('AI?', span);
  return fragment;
}

const CHART_W = 120;
const CHART_H = 24;
const CHART_GAP_S = 10;

/**
 * A see-through chart of the AI value over the running time of a video: x is the time, y the value around that
 * position. Unwatched stretches stay empty, a dashed line marks the warning threshold and a bar the current position.
 */
function chart(verdict: OkVerdict, options: DisplayOptions): SVGElement[] {
  if (verdict.source !== 'frames' || !verdict.series.length || !options.showScore) return [];
  const { series, position, duration } = verdict;
  const x = (at: number) => Math.min(CHART_W, Math.max(0, (at / duration) * CHART_W));
  const y = (value: number) => CHART_H * (1 - value);
  const svg = svgNode('svg', { class: 'chart', viewBox: `0 0 ${CHART_W} ${CHART_H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const line = (attributes: Record<string, string | number>) => svgNode('line', { 'vector-effect': 'non-scaling-stroke', ...attributes });
  const threshold = y(model.video.threshold);
  svg.append(line({ x1: 0, x2: CHART_W, y1: threshold, y2: threshold, stroke: 'rgba(255,255,255,0.45)', 'stroke-dasharray': '2 2' }));
  for (const segment of segments(series, duration)) {
    const points = segment.map(([at, value]) => `${x(at).toFixed(1)},${y(value).toFixed(1)}`);
    const [first, last] = [x(segment[0][0]).toFixed(1), x(segment.at(-1)![0]).toFixed(1)];
    svg.append(
      svgNode('path', { d: `M${first},${CHART_H}L${points.join('L')}L${last},${CHART_H}Z`, fill: 'rgba(255,255,255,0.35)' }),
      svgNode('polyline', { points: points.join(' '), fill: 'none', stroke: '#fff', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }),
    );
  }
  const now = x(position);
  svg.append(line({ x1: now, x2: now, y1: 0, y2: CHART_H, stroke: '#fff', 'stroke-width': 1.5 }));
  return [svg];
}

/** Splits the series where the viewer skipped ahead, and keeps at most one point, the highest, per chart step. */
function segments(series: [number, number][], duration: number): [number, number][][] {
  const all: [number, number][][] = [];
  let step = -1;
  let previous = -Infinity;
  const width = duration / CHART_W;
  for (const [at, value] of series) {
    if (at - previous > CHART_GAP_S) all.push([]);
    const segment = all.at(-1)!;
    const here = Math.floor(at / width);
    if (here === step && segment.length) segment.at(-1)![1] = Math.max(segment.at(-1)![1], value);
    else segment.push([at, value]);
    step = here;
    previous = at;
  }
  return all;
}

function svgNode(name: string, attributes: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function checkMark(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 8.5l3.2 3.2L13 4.8');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#fff');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function aiLabel(verdict: OkVerdict, showScore: boolean, label = 'AI'): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(label);
  let detail: string | null = null;
  if (verdict.source === 'synthid' || verdict.source === 'watermark') detail = browser.i18n.getMessage('badgeWatermark');
  else if (verdict.source === 'platform') detail = PLATFORM_NAMES[verdict.platform];
  else if (verdict.source === 'metadata') detail = browser.i18n.getMessage('badgeMetadata');
  else if (showScore) detail = `${Math.round(verdict.score * 100)} %`;
  if (detail) {
    const span = document.createElement('span');
    span.className = 'score';
    span.textContent = detail;
    fragment.append(span);
  }
  return fragment;
}

const PLATFORM_NAMES: Record<Platform, string> = {
  pixiv: 'pixiv',
  deviantart: 'DeviantArt',
  commons: 'Commons',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
};

const SCHEME_NAMES: Record<WatermarkScheme, string> = {
  'stable-diffusion': 'Stable Diffusion',
  sdxl: 'SDXL',
  flux: 'FLUX',
  'nova-canvas': 'Amazon Nova Canvas',
  bytedance: 'ByteDance (Doubao, Jimeng)',
  'gemini-visible': 'Gemini',
  'kling-visible': 'Kling',
  'grok-visible': 'Grok',
  'doubao-visible': 'Doubao',
  'jimeng-visible': 'Jimeng',
  'qwen-visible': 'Qwen',
  'bing-visible': 'Bing Image Creator',
  'meta-visible': 'Meta AI',
  'dalle-visible': 'DALL·E 2',
  'sora-visible': 'Sora',
};

const VISIBLE_SCHEMES: ReadonlySet<WatermarkScheme> = new Set([
  'gemini-visible',
  'kling-visible',
  'grok-visible',
  'doubao-visible',
  'jimeng-visible',
  'qwen-visible',
  'bing-visible',
  'meta-visible',
  'dalle-visible',
  'sora-visible',
]);

function reasonText(verdict: Extract<Verdict, { source: 'metadata' }>): string {
  return browser.i18n.getMessage(`reason_${verdict.reason.replace('-', '_')}`);
}

type ScoredState = Extract<BadgeState, { verdict: OkVerdict }>;

const MODEL_RESULT = {
  ai: { headline: 'detailsLikelyAi', status: 'hit' },
  possible: { headline: 'detailsPossibleAi', status: 'maybe' },
  clean: { headline: 'detailsClean', status: 'clear' },
} as const;

function detailsContent(state: BadgeState, options: DisplayOptions): HTMLElement[] {
  switch (state.kind) {
    case 'pending':
      return [text('div', 'title', browser.i18n.getMessage('tooltipPending'))];
    case 'failed':
      return [
        text('div', 'title', browser.i18n.getMessage('detailsFailed')),
        text('div', 'note', browser.i18n.getMessage(`error_${state.error}`)),
      ];
    case 'clean':
    case 'possible':
    case 'ai':
      return [text('div', 'title', headline(state)), checkList(state, options)];
  }
}

function headline({ kind, verdict }: ScoredState): string {
  if (verdict.source === 'frames') {
    if (kind !== 'possible') return browser.i18n.getMessage('detailsVideoClean');
    return browser.i18n.getMessage(verdict.throughout ? 'detailsVideoThroughout' : 'detailsVideoPossible');
  }
  return browser.i18n.getMessage(verdict.source === 'model' ? MODEL_RESULT[kind].headline : 'detailsLabeledAi');
}

function checkList({ kind, verdict }: ScoredState, options: DisplayOptions): HTMLElement {
  const message = (key: string, substitutions?: string[]) => browser.i18n.getMessage(key, substitutions);
  if (verdict.source === 'platform') {
    const note = text('div', 'note', message(`platform_${verdict.platform}`));
    const list = text('ul', 'checks');
    list.append(row(message('detailsPlatform'), 'hit', message('detailsFound'), note));
    for (const name of ['badgeMetadata', 'detailsWatermark', 'detailsModels']) list.append(row(message(name), 'off', message('detailsSkipped')));
    return list;
  }
  const metadata =
    verdict.source === 'metadata'
      ? row(message('badgeMetadata'), 'hit', message('detailsFound'), text('div', 'note', reasonText(verdict)))
      : statusRow(message('badgeMetadata'), verdict.metadata, message('detailsNoMetadata'));
  if (verdict.source === 'frames') {
    const note = text('div', 'note', message('detailsVideoNote', [percent(model.video.threshold)]));
    if (verdict.parts.length) note.append(text('div', '', message('detailsVideoParts', [verdict.parts.map(timeRange).join(', ')])));
    if (verdict.now !== null) note.append(text('div', '', message('detailsVideoNow', [`${Math.round(verdict.now * 100)} %`])));
    const list = text('ul', 'checks');
    const value = row(message('detailsModels'), kind === 'possible' ? 'maybe' : 'off', `${Math.round(verdict.score * 100)} %`, note);
    list.append(metadata, row(message('detailsWatermark'), 'off', message('detailsSkipped')), value);
    return list;
  }
  const provider = verdict.source === 'synthid' && (verdict.provider === 'openai' ? 'SynthID, OpenAI' : 'SynthID, Google');
  const watermark =
    verdict.source === 'model'
      ? statusRow(message('detailsWatermark'), verdict.watermark, message('detailsNoWatermark'))
      : verdict.source === 'watermark'
        ? row(
            message(VISIBLE_SCHEMES.has(verdict.scheme) ? 'detailsVisibleWatermark' : 'detailsWatermark'),
            'hit',
            message('detailsWatermarkFound', [SCHEME_NAMES[verdict.scheme]]),
          )
      : provider
        ? row(message('detailsWatermark'), 'hit', message('detailsWatermarkFound', [provider]))
        : row(message('detailsWatermark'), 'off', message('detailsSkipped'));
  const models =
    verdict.source === 'model'
      ? row(message('detailsModels'), MODEL_RESULT[kind].status, percent(verdict.score), modelTable(verdict, options))
      : row(message('detailsModels'), 'off', message('detailsSkipped'));
  const list = text('ul', 'checks');
  list.append(metadata, watermark, models);
  return list;
}

function statusRow(name: string, status: CheckStatus, clearText: string): HTMLElement {
  if (status === 'clear') return row(name, 'clear', clearText);
  return row(name, 'off', browser.i18n.getMessage(status === 'off' ? 'detailsOff' : 'detailsSkipped'));
}

function row(name: string, status: 'hit' | 'maybe' | 'clear' | 'off', value: string, extra?: HTMLElement): HTMLElement {
  const item = text('li', `check ${status}`);
  item.append(text('span', 'dot'), text('span', 'name', name), text('span', 'value', value));
  if (extra) item.append(extra);
  return item;
}

function modelTable(verdict: ModelVerdict, { threshold, possibleFrom }: DisplayOptions): HTMLElement {
  const table = text('div', 'models');
  verdict.models.forEach((score, i) => {
    const bar = text('span', possibleFrom === null ? 'bar' : 'bar tiered');
    bar.style.setProperty('--threshold', `${threshold * 100}%`);
    if (possibleFrom !== null) bar.style.setProperty('--possible', `${possibleFrom * 100}%`);
    const fill = text('span');
    fill.style.width = `${score * 100}%`;
    bar.append(fill);
    table.append(text('span', 'name', model.models[i].label), bar, text('span', 'value', percent(score)));
  });
  const { weights } = model.calibration;
  const total = weights.reduce((sum, w) => sum + w, 0);
  const shares = weights.map((w) => Math.round((w / total) * 100)).join(' : ');
  const note =
    weights.length > 1
      ? browser.i18n.getMessage('detailsModelNote', [percent(threshold), shares])
      : browser.i18n.getMessage('detailsThreshold', [percent(threshold)]);
  const tier = possibleFrom === null ? '' : ` · ${browser.i18n.getMessage('detailsPossibleFrom', [percent(possibleFrom)])}`;
  table.append(text('div', 'note', note + tier));
  return table;
}

function text(tag: string, className = '', content = ''): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function timeRange([from, to]: TimeRange): string {
  return `${clock(from)}–${clock(to)}`;
}

function clock(seconds: number): string {
  const total = Math.floor(seconds);
  const [hours, minutes, rest] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, String(total % 60).padStart(2, '0')];
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

let percentFormat: Intl.NumberFormat | null = null;

function percent(value: number): string {
  percentFormat ??= new Intl.NumberFormat(browser.i18n.getUILanguage(), { style: 'percent', maximumFractionDigits: 1 });
  return percentFormat.format(value);
}
