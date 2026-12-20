/** The help article that YouTube links from its notice on altered or synthetic content. */
export const YOUTUBE_AI_ARTICLE = 'support.google.com/youtube/answer/15447836';
/** The attribute of the root element that lists the videos whose page data holds that notice, separated by spaces. */
export const LABELLED_ATTRIBUTE = 'data-ai-watermark-youtube-labelled';
const NOTICE_SECTION = 'howThisWasMadeSectionViewModel';
const MAX_DEPTH = 64;

/**
 * Whether the data of a watch page holds YouTube's "How this was made" notice on altered or synthetic content.
 * The data always has it, while the page draws it into the description only on some loads.
 */
export function hasAiNotice(data: unknown): boolean {
  const open: [unknown, number][] = [[data, 0]];
  while (open.length) {
    const [value, depth] = open.pop()!;
    if (!value || typeof value !== 'object' || depth > MAX_DEPTH) continue;
    for (const [key, child] of Object.entries(value)) {
      if (key === NOTICE_SECTION && JSON.stringify(child)?.includes(YOUTUBE_AI_ARTICLE)) return true;
      if (child && typeof child === 'object') open.push([child, depth + 1]);
    }
  }
  return false;
}

/** The ids of the videos that the page script found the notice for. */
export function labelledVideos(root: Element): string[] {
  return root.getAttribute(LABELLED_ATTRIBUTE)?.split(' ') ?? [];
}
