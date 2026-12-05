/**
 * Help overlay (`?`, RENDERING_SPEC §5): the preview shortcuts **from the
 * app's keymap** (bindings with a preview `when`), read each time it opens,
 * so rebound keys and the shortcuts of later steps show up by themselves.
 * Closes on a backdrop click, `?` (its command) or `Esc` (the page's `Esc`
 * list). A click on a row runs its command: with single-key shortcuts off,
 * the help is one of the ways to reach them (EDITOR_SPEC §7). Lives inside
 * the iframe.
 */
import type { Shortcut } from '../src/bridge';
import { el, type Feature, type Page } from './page';

export class Help implements Feature {
  private page!: Page;
  private overlay!: HTMLElement;

  init(page: Page): void {
    this.page = page;
    this.overlay = el(page.doc, 'div', { id: 'mdv-help', hidden: true });
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-label', 'Keyboard shortcuts');
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
    page.doc.body.append(this.overlay);
  }

  get isOpen(): boolean {
    return !this.overlay.hidden;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.show(this.page.shortcuts());
  }

  close(): void {
    this.overlay.hidden = true;
  }

  private show(shortcuts: Shortcut[]): void {
    const doc = this.page.doc;
    const rows = shortcuts.flatMap(({ keys, title, command }) => {
      const run = el(doc, 'button', { type: 'button', className: 'run', textContent: title });
      run.addEventListener('click', () => {
        this.close();
        this.page.run(command);
      });
      return [
        el(
          doc,
          'dt',
          {},
          ...keys.split(' ').flatMap((k, i) => [i ? ' ' : '', el(doc, 'kbd', { textContent: k })]),
        ),
        el(doc, 'dd', {}, run),
      ];
    });
    const box = el(
      doc,
      'div',
      { className: 'box' },
      el(doc, 'h3', { textContent: 'Keyboard shortcuts' }),
      el(doc, 'dl', {}, ...rows),
      el(doc, 'p', { className: 'hint', textContent: 'Esc closes' }),
    );
    this.overlay.replaceChildren(box);
    this.overlay.hidden = false;
  }
}
