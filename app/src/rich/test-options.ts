/** Rich extension options for tests (no app, no engines loaded). */
import { createPreviewCaches } from '../lru';
import type { RichOptions } from './index';

export function richOptions(o: Partial<RichOptions> = {}): RichOptions {
  return {
    emoji: null,
    caches: createPreviewCaches(),
    blockRemote: () => false,
    appearance: () => ['light', 'github'],
    loadRemoteImages: () => undefined,
    followHref: () => undefined,
    largeFile: 5 * 1024 * 1024,
    ...o,
  };
}
