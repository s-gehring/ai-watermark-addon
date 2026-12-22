import type { VideoPlatform } from '../shared/messages';
import { labelledVideos, YOUTUBE_AI_ARTICLE } from './youtube-notice';

const YOUTUBE_AI_NOTICE = `how-this-was-made-section-view-model a[href*="${YOUTUBE_AI_ARTICLE}"]`;
const TIKTOK_AI_TAG = '[data-e2e="aigc-tag"]';

// The label that Instagram and Facebook show on AI content, in the languages of both sites (logged out, 2026-12-18).
const META_AI_LABELS = [
  'AI content', 'AI içeriği', 'AI obsah', 'AI sadržaj', 'AI कंटेंट', 'AI কনটেন্ট', 'AI 內容', 'AI 内容', 'AI 콘텐츠', 'AI-content',
  'AI-indhold', 'AI-inhoud', 'AI-innehåll', 'AI-генерисани садржаји', 'AIコンテンツ', 'Contenido de IA', 'Contenu IA', 'Contenu d’IA',
  'Contenuti IA', 'Conteúdo de IA', 'Conteúdos gerados por IA', 'Conţinut AI', 'KI-Inhalt', 'KI-Inhalte', 'KI-innhold', 'Kandungan AI',
  'Konten AI', 'MI-tartalom', 'Nội dung AI', 'Obsah AI', 'Tekoälysisältö', 'Treści utworzone przez SI', 'Περιεχόμενο τεχνητής νοημοσύνης',
  'ИИ-контент', 'Садржај направљен помоћу вештачке интелигенције', 'Съдържание от AI', 'ШІ-контент', 'תוכן שנוצר באמצעות AI', 'محتوى AI',
  'เนื้อหาที่สร้างโดย AI',
];
// The same label in the data that the page embeds, for languages missing above.
const META_LABEL_FIELD = /"(?:attribution_label_text|zero_click_transparency_label)":"((?:[^"\\]|\\.){1,80})"/g;
const POST = 'article, [role="article"]';
const MAX_LABEL_LENGTH = 60;

let metaLabels: Set<string> | null = null;

const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();

export function videoPlatformOf(hostname: string): VideoPlatform | null {
  if (hostname === 'www.youtube.com') return 'youtube';
  if (hostname === 'www.tiktok.com') return 'tiktok';
  if (hostname === 'www.instagram.com') return 'instagram';
  if (hostname === 'www.facebook.com') return 'facebook';
  return null;
}

export function showsAd(platform: VideoPlatform | null, video: Element): boolean {
  return platform === 'youtube' && !!video.closest('.ad-showing');
}

function youtubeLabel(video: Element): boolean {
  const page = video.closest('ytd-watch-flexy, ytd-shorts');
  const shown = page?.getAttribute('video-id');
  if (shown && !location.href.includes(shown)) return false;
  // the page draws the notice only on some loads, so the page script also reads it from the page's data
  return !!page?.querySelector(YOUTUBE_AI_NOTICE) || (!!shown && labelledVideos(document.documentElement).includes(shown));
}

function knownMetaLabels(): Set<string> {
  if (metaLabels) return metaLabels;
  metaLabels = new Set(META_AI_LABELS);
  for (const script of document.scripts) {
    if (script.src) continue;
    for (const [, text] of (script.textContent ?? '').matchAll(META_LABEL_FIELD)) {
      try {
        metaLabels.add(normalized(JSON.parse(`"${text}"`) as string));
      } catch {
        // not a JSON string
      }
    }
  }
  return metaLabels;
}

function lowestCommonAncestor(a: Element, b: Element): Element | null {
  for (let box = a.parentElement; box; box = box.parentElement) if (box.contains(b)) return box;
  return null;
}

// A label belongs to the video if the smallest part of the page that holds both holds no other video and no other post.
function metaLabel(video: Element): boolean {
  const labels = knownMetaLabels();
  for (const span of document.querySelectorAll('span')) {
    if (span.firstElementChild || (span.textContent?.length ?? 0) > MAX_LABEL_LENGTH) continue;
    if (!labels.has(normalized(span.textContent ?? ''))) continue;
    const box = lowestCommonAncestor(video, span);
    if (box && box.querySelectorAll('video').length === 1 && box.querySelectorAll(POST).length <= 1) return true;
  }
  return false;
}

export function hasAiLabel(platform: VideoPlatform, video: Element): boolean {
  if (showsAd(platform, video)) return false;
  if (platform === 'youtube') return youtubeLabel(video);
  if (platform === 'tiktok') return !!video.closest('article')?.querySelector(TIKTOK_AI_TAG);
  return metaLabel(video);
}
