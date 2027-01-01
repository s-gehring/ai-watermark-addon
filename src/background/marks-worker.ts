import { MarkSearch, type Mark } from './marks';
import type { PixelImage } from './preprocess';

/** `find` starts the checks of an image, `crop` continues them and `end` forgets the image. */
export type MarksRequest = { id: number; task: 'find'; image: PixelImage } | { id: number; task: 'crop' | 'end' };

export type MarksResponse = { id: number; mark: Mark | null } | { id: number; failed: true };

const scope = self as unknown as {
  postMessage(message: MarksResponse): void;
  onmessage: ((event: MessageEvent<MarksRequest>) => void) | null;
};
const searches = new Map<number, MarkSearch>();

async function answer(id: number, search: Promise<Mark | null> | undefined): Promise<void> {
  try {
    scope.postMessage({ id, mark: (await search) ?? null });
  } catch (error) {
    console.error('[ai-watermark] watermark check failed', error);
    scope.postMessage({ id, failed: true });
  }
}

scope.onmessage = ({ data }) => {
  const { id, task } = data;
  if (task === 'find') {
    const search = new MarkSearch(data.image);
    searches.set(id, search);
    void answer(id, search.find());
  } else if (task === 'crop') {
    void answer(id, searches.get(id)?.findCropped());
  } else {
    searches.delete(id);
  }
};
