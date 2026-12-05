/**
 * Tables (RENDERING_SPEC §8): `pome-render` writes the scroll box
 * (`div.table > div.table-wrap > table`, column classes, `<wbr>` in paths);
 * this adds the Expand button once per inserted table. `e` sets every table
 * (`preview.tablesWide`); a per-table choice lives on its node, so a kept
 * table keeps it (EDITOR_SPEC §8).
 */
import type { PreviewPrefs } from '../src/bridge';
import { barButton } from './code';
import type { Overflow } from './overflow';
import { el, type Feature, type Page } from './page';

export function setTableWide(box: Element, on: boolean): void {
  box.classList.toggle('wide', on);
  box.querySelector(':scope > .bar > .wide-btn')?.setAttribute('aria-pressed', `${on}`);
}

export class Tables implements Feature {
  private page!: Page;
  private wide = false;
  private readonly boxes = new WeakSet<Element>();

  constructor(private readonly overflow: Overflow) {}

  init(page: Page): void {
    this.page = page;
    page.article.addEventListener('click', (e) => {
      const button = (e.target as Element).closest?.('.table > .bar > .wide-btn');
      const box = button?.parentElement?.parentElement;
      if (!box || !this.boxes.has(box)) return;
      setTableWide(box, !box.classList.contains('wide'));
      this.overflow.markAll();
    });
  }

  blocksInserted(elements: Element[]): void {
    for (const e of elements) {
      if (e.matches('div.table')) this.setup(e);
      else for (const box of e.querySelectorAll('div.table')) this.setup(box);
    }
  }

  prefsChanged(prefs: PreviewPrefs): void {
    if (prefs.tablesWide === this.wide) return;
    this.wide = prefs.tablesWide;
    for (const box of this.page.article.querySelectorAll('.table'))
      if (this.boxes.has(box)) setTableWide(box, this.wide);
    this.overflow.markAll();
  }

  private setup(box: Element): void {
    if (this.boxes.has(box) || !box.querySelector(':scope > .table-wrap > table')) return;
    this.boxes.add(box);
    const doc = this.page.doc;
    box.prepend(
      el(
        doc,
        'div',
        { className: 'bar' },
        barButton(doc, 'Expand', 'Toggle full width', 'wide-btn'),
      ),
    );
    setTableWide(box, this.wide);
    this.overflow.watch(box);
  }
}
