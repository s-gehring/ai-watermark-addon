import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasAiLabel, videoPlatformOf } from '../../src/content/video-labels';
import { LABELLED_ATTRIBUTE } from '../../src/content/youtube-notice';

const AI_NOTICE = 'answer/15447836';

interface Page {
  container: string;
  content?: string;
  shown?: string;
  ad?: boolean;
}

function videoOn({ container, content = '', shown, ad = false }: Page): Element {
  const page = {
    getAttribute: () => shown ?? null,
    querySelector: (selector: string) => ([AI_NOTICE, 'aigc-tag'].some((mark) => selector.includes(mark) && content.includes(mark)) ? {} : null),
  };
  const closest = (selector: string) => (selector === '.ad-showing' ? (ad ? {} : null) : selector.split(', ').includes(container) ? page : null);
  return { closest } as unknown as Element;
}

const open = (url: string) => vi.stubGlobal('location', new URL(url));
const labelledInPageData = (ids: string) =>
  vi.stubGlobal('document', { documentElement: { getAttribute: (name: string) => (name === LABELLED_ATTRIBUTE ? ids || null : null) } });

afterEach(() => vi.unstubAllGlobals());

describe('videoPlatformOf', () => {
  it('knows the sites whose AI labels can be read', () => {
    expect(videoPlatformOf('www.youtube.com')).toBe('youtube');
    expect(videoPlatformOf('www.tiktok.com')).toBe('tiktok');
    expect(videoPlatformOf('www.instagram.com')).toBe('instagram');
    expect(videoPlatformOf('www.facebook.com')).toBe('facebook');
    expect(videoPlatformOf('youtube.com.example.org')).toBeNull();
  });
});

describe('hasAiLabel on YouTube', () => {
  const watch = { container: 'ytd-watch-flexy', content: `https://support.google.com/youtube/${AI_NOTICE}?hl=de`, shown: '0NrnG_bnrGY' };

  beforeEach(() => labelledInPageData(''));

  it('finds the AI notice of a watch page and of a short', () => {
    open('https://www.youtube.com/watch?v=0NrnG_bnrGY');
    expect(hasAiLabel('youtube', videoOn(watch))).toBe(true);
    open('https://www.youtube.com/shorts/39nx01eESaI');
    expect(hasAiLabel('youtube', videoOn({ ...watch, container: 'ytd-shorts', shown: undefined }))).toBe(true);
  });

  it('does not count the notice about automatic dubbing', () => {
    open('https://www.youtube.com/watch?v=0NrnG_bnrGY');
    expect(hasAiLabel('youtube', videoOn({ ...watch, content: 'https://support.google.com/youtube/answer/15569972' }))).toBe(false);
  });

  it('ignores the notice of the previous video while the next one loads', () => {
    open('https://www.youtube.com/watch?v=Asn83vtHXyg');
    expect(hasAiLabel('youtube', videoOn(watch))).toBe(false);
  });

  it('finds the notice in the page data when the page does not draw it', () => {
    open('https://www.youtube.com/watch?v=0NrnG_bnrGY');
    labelledInPageData('Asn83vtHXyg 0NrnG_bnrGY');
    expect(hasAiLabel('youtube', videoOn({ ...watch, content: '' }))).toBe(true);
    labelledInPageData('Asn83vtHXyg');
    expect(hasAiLabel('youtube', videoOn({ ...watch, content: '' }))).toBe(false);
  });

  it('does not take the page data of the previous video for the next one', () => {
    open('https://www.youtube.com/watch?v=Asn83vtHXyg');
    labelledInPageData('0NrnG_bnrGY');
    expect(hasAiLabel('youtube', videoOn({ ...watch, content: '' }))).toBe(false);
  });

  it('ignores ads and players outside the page of the video', () => {
    open('https://www.youtube.com/watch?v=0NrnG_bnrGY');
    expect(hasAiLabel('youtube', videoOn({ ...watch, ad: true }))).toBe(false);
    expect(hasAiLabel('youtube', videoOn({ ...watch, container: 'ytd-miniplayer' }))).toBe(false);
  });
});

describe('hasAiLabel on TikTok', () => {
  it('reads the AI tag of the post that contains the video', () => {
    expect(hasAiLabel('tiktok', videoOn({ container: 'article', content: 'aigc-tag' }))).toBe(true);
    expect(hasAiLabel('tiktok', videoOn({ container: 'article' }))).toBe(false);
    expect(hasAiLabel('tiktok', videoOn({ container: 'div', content: 'aigc-tag' }))).toBe(false);
  });
});

class FakeElement {
  parentElement: FakeElement | null = null;
  readonly children: FakeElement[] = [];

  constructor(
    readonly tag: string,
    private readonly text = '',
    private readonly role = '',
  ) {}

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join('');
  }

  append(...children: FakeElement[]): this {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
    return this;
  }

  contains(other: FakeElement): boolean {
    for (let node: FakeElement | null = other; node; node = node.parentElement) if (node === this) return true;
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(', ').some((part) => part === this.tag || (part === '[role="article"]' && this.role === 'article'));
  }

  closest(selector: string): FakeElement | null {
    for (let node: FakeElement | null = this; node; node = node.parentElement) if (node.matches(selector)) return node;
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const walk = (node: FakeElement) => node.children.forEach((child) => (child.matches(selector) && found.push(child), walk(child)));
    walk(this);
    return found;
  }
}

const el = (tag: string, ...children: FakeElement[]) => new FakeElement(tag).append(...children);
const text = (content: string) => new FakeElement('span', content);
const label = (content = 'KI-Inhalte') => el('span', text(content));

async function metaPage(body: FakeElement, data = '') {
  vi.resetModules();
  vi.stubGlobal('document', { scripts: [{ src: '', textContent: data }], querySelectorAll: (selector: string) => body.querySelectorAll(selector) });
  return (await import('../../src/content/video-labels')).hasAiLabel;
}

const asElement = (node: FakeElement) => node as unknown as Element;

describe('hasAiLabel on Instagram and Facebook', () => {
  it('reads the label next to the video of a reel page', async () => {
    const video = el('video');
    const hasLabel = await metaPage(el('body', el('main', el('div', video), el('header', el('div', label(), text('Original-Audio'))))));
    expect(hasLabel('instagram', asElement(video))).toBe(true);
  });

  it('knows the label in other languages and with a non-breaking space', async () => {
    for (const content of ['AI content', 'Contenu\u00a0IA', 'AIコンテンツ']) {
      const video = el('video');
      const hasLabel = await metaPage(el('body', el('div', video), label(content)));
      expect(hasLabel('facebook', asElement(video))).toBe(true);
    }
  });

  it('learns the label of further languages from the data in the page', async () => {
    const video = el('video');
    const body = el('body', el('div', video), label('Contingut d’IA'));
    expect((await metaPage(body))('instagram', asElement(video))).toBe(false);
    expect((await metaPage(body, '{"ai_label_info":{"attribution_label_text":"Contingut d\\u2019IA"}}'))('instagram', asElement(video))).toBe(true);
  });

  it('takes the label only from the post of the video', async () => {
    const [first, second] = [el('video'), el('video')];
    const feed = await metaPage(el('body', el('main', el('article', first), el('article', el('img'), label('AI content')))));
    expect(feed('instagram', asElement(first))).toBe(false);
    const reels = await metaPage(el('body', el('div', el('div', first, text('a')), el('div', second, label()))));
    expect(reels('instagram', asElement(first))).toBe(false);
    expect(reels('instagram', asElement(second))).toBe(true);
  });

  it('ignores the words inside a longer caption', async () => {
    const video = el('video');
    const hasLabel = await metaPage(el('body', el('div', video), el('span', text('KI-Inhalte made by me'))));
    expect(hasLabel('instagram', asElement(video))).toBe(false);
  });
});
