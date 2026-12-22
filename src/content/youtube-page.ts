// Runs in the page's own context on YouTube, where the data of each watch page can be read, and marks the videos whose
// data holds YouTube's AI notice on the root element. The content script reads that mark next to the notice in the page.
import { hasAiNotice, LABELLED_ATTRIBUTE, labelledVideos } from './youtube-notice';

const REMEMBERED = 20;

interface WatchData {
  playerResponse?: { videoDetails?: { videoId?: unknown } };
  response?: unknown;
}

function note(videoId: unknown, data: unknown): void {
  if (typeof videoId !== 'string' || !hasAiNotice(data)) return;
  const root = document.documentElement;
  const known = labelledVideos(root).filter((id) => id && id !== videoId);
  root.setAttribute(LABELLED_ATTRIBUTE, [...known.slice(1 - REMEMBERED), videoId].join(' '));
}

// a video opened inside the page
document.addEventListener('yt-navigate-finish', (event) => {
  const response = (event as CustomEvent<{ response?: WatchData } | null>).detail?.response;
  note(response?.playerResponse?.videoDetails?.videoId, response?.response);
});

// the video the page was loaded with
const page = window as unknown as { ytInitialPlayerResponse?: WatchData['playerResponse']; ytInitialData?: unknown };
note(page.ytInitialPlayerResponse?.videoDetails?.videoId, page.ytInitialData);
