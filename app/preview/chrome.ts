/**
 * Page chrome (RENDERING_SPEC §2, §5): toolbar (top right), reading progress
 * bar, and the layout preferences (justify, document language for
 * hyphenation). The toolbar buttons run app commands, like the keys.
 */
import type { PreviewPrefs } from '../src/bridge';
import { el, type Feature, type Page } from './page';

export class Chrome implements Feature {
  private page!: Page;
  private progress!: HTMLElement;
  private bar!: HTMLElement;

  init(page: Page): void {
    this.page = page;
    const doc = page.doc;
    const button = (title: string, command: string): HTMLButtonElement => {
      const b = el(doc, 'button', { type: 'button', title });
      b.addEventListener('click', () => page.run(command));
      return b;
    };
    this.progress = el(doc, 'div', { id: 'mdv-progress' });
    const help = button('Keyboard shortcuts (?)', 'preview.help');
    help.textContent = '?';
    help.setAttribute('aria-label', help.title);
    this.bar = el(doc, 'div', { id: 'mdv-bar' }, help);
    doc.body.append(this.progress, this.bar);
  }

  prefsChanged(prefs: PreviewPrefs): void {
    this.page.article.classList.toggle('justify', prefs.justify);
    // Hyphenation follows the document language (RENDERING_SPEC §2).
    this.page.root.lang = prefs.language;
    // Zen mode (EDITOR_SPEC §4.1): no toolbar.
    this.bar.hidden = prefs.zen === true;
  }

  scrolled(): void {
    const s = this.page.scroller;
    const max = s.scrollHeight - s.clientHeight;
    this.progress.style.transform = `scaleX(${max > 0 ? Math.min(1, s.scrollTop / max) : 1})`;
  }
}
