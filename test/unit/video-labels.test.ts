import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasAiLabel, videoPlatformOf } from '../../src/content/video-labels';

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

afterEach(() => vi.unstubAllGlobals());

describe('videoPlatformOf', () => {
  it('knows the sites whose AI labels can be read', () => {
    expect(videoPlatformOf('www.youtube.com')).toBe('youtube');
    expect(videoPlatformOf('www.tiktok.com')).toBe('tiktok');
    expect(videoPlatformOf('youtube.com.example.org')).toBeNull();
  });
});

describe('hasAiLabel on YouTube', () => {
  const watch = { container: 'ytd-watch-flexy', content: `https://support.google.com/youtube/${AI_NOTICE}?hl=de`, shown: '0NrnG_bnrGY' };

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
