/**
 * Remote images and media (EDITOR_SPEC §7, §13.3): with `preview.remoteImages:
 * "block"`, those from the network are held back before they enter the page
 * (`blockRemoteImages`, in the resource rewrite) and a banner above the
 * document offers "Load remote images" for this document (the app keeps that
 * choice for the window). A settings change applies at once.
 */
import type { PreviewPrefs } from '../src/bridge';
import { el, type Feature, type Page } from './page';
import { blockRemoteImages, unblockRemoteImages } from './resources';

export class RemoteImages implements Feature {
  private page!: Page;
  private banner!: HTMLElement;
  private blocked = false;

  init(page: Page): void {
    this.page = page;
    const doc = page.doc;
    const load = el(doc, 'button', { type: 'button', textContent: 'Load remote images' });
    load.addEventListener('click', () => page.app()?.loadRemoteImages());
    this.banner = el(
      doc,
      'div',
      { id: 'mdv-remote', hidden: true },
      el(doc, 'span', { textContent: 'Remote images blocked' }),
      load,
    );
    this.banner.setAttribute('role', 'status');
    page.article.before(this.banner);
  }

  prefsChanged(prefs: PreviewPrefs): void {
    const block = prefs.remoteImages === 'block';
    if (block === this.blocked) return;
    this.blocked = block;
    if (block) blockRemoteImages(this.page.article);
    else unblockRemoteImages(this.page.article);
    this.update();
  }

  rendered(): void {
    this.update();
  }

  private update(): void {
    this.banner.hidden =
      !this.blocked || this.page.article.querySelector('.remote-blocked') === null;
  }
}
