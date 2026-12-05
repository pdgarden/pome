/**
 * Heading anchors (RENDERING_SPEC §4): `pome-render` writes the `a.hlink`
 * first in each heading (shown on hover / focus by `mdv.css`). A click
 * scrolls to the heading and copies `#id`, a link that pastes as is into
 * markdown (EDITOR_SPEC §7), then toasts "Link copied". One delegated
 * listener: blocks come and go.
 */
import { copyText, type Feature, type Page } from './page';

export class Anchors implements Feature {
  init(page: Page): void {
    page.article.addEventListener('click', (e) => {
      const a = (e.target as Element).closest?.('a.hlink');
      const hash = a?.getAttribute('href');
      if (!a || !hash?.startsWith('#')) return;
      e.preventDefault();
      page.doc.defaultView?.history.replaceState(null, '', hash);
      a.parentElement?.scrollIntoView();
      void copyText(page.doc, hash).then(() => page.toast('Link copied'));
    });
  }
}
