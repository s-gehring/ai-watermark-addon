import type { VideoPlatform } from '../shared/messages';

const YOUTUBE_AI_NOTICE = 'how-this-was-made-section-view-model a[href*="support.google.com/youtube/answer/15447836"]';
const TIKTOK_AI_TAG = '[data-e2e="aigc-tag"]';

export function videoPlatformOf(hostname: string): VideoPlatform | null {
  if (hostname === 'www.youtube.com') return 'youtube';
  if (hostname === 'www.tiktok.com') return 'tiktok';
  return null;
}

function youtubeLabel(video: Element): boolean {
  if (video.closest('.ad-showing')) return false;
  const page = video.closest('ytd-watch-flexy, ytd-shorts');
  const shown = page?.getAttribute('video-id');
  if (shown && !location.href.includes(shown)) return false;
  return !!page?.querySelector(YOUTUBE_AI_NOTICE);
}

export function hasAiLabel(platform: VideoPlatform, video: Element): boolean {
  if (platform === 'youtube') return youtubeLabel(video);
  return !!video.closest('article')?.querySelector(TIKTOK_AI_TAG);
}
