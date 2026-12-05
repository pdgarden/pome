/**
 * Code blocks (RENDERING_SPEC §7): toolbar (Wrap, Expand, Copy, language
 * label), line number gutter, scroll / wrap / wide modes, highlighting.
 *
 * `pome-render` writes the wrapper (`div.code > pre > code`, rulers `r80` /
 * `r120`, `data-lines`, `data-lang`); this only adds inside it, once per
 * inserted block. A kept block keeps its nodes, so a per-block Wrap / Expand
 * choice survives edits elsewhere (EDITOR_SPEC §8). `w` sets the mode of
 * every block (`preview.codeMode`), `l` the gutter (`preview.lineNumbers`).
 */
import type { CodeMode, PreviewPrefs } from '../src/bridge';
import type { Highlighter } from './highlight';
import type { Overflow } from './overflow';
import { copyText, el, type Feature, type Page } from './page';

/** Gutter lines at most (`data-lines` comes from the document). */
const MAX_LINES = 100_000;
const COPIED_MS = 1200;

/** Gutter text: `1\n2\n…` for `data-lines`, else the lines of the code. */
export function lineNumbers(dataLines: string | undefined, code: string): string {
  let n = Number(dataLines);
  if (!Number.isInteger(n) || n < 1) n = Math.max(1, code.replace(/\n$/, '').split('\n').length);
  n = Math.min(n, MAX_LINES);
  return Array.from({ length: n }, (_, i) => i + 1).join('\n');
}

/** Sets a block's mode (exclusive) and its pressed buttons. */
export function setCodeMode(box: Element, mode: CodeMode): void {
  box.classList.toggle('wrap', mode === 'wrap');
  box.classList.toggle('wide', mode === 'wide');
  box
    .querySelector(':scope > .bar > .wrap-btn')
    ?.setAttribute('aria-pressed', `${mode === 'wrap'}`);
  box
    .querySelector(':scope > .bar > .wide-btn')
    ?.setAttribute('aria-pressed', `${mode === 'wide'}`);
}

/** A block's current mode. */
export function codeModeOf(box: Element): CodeMode {
  if (box.classList.contains('wrap')) return 'wrap';
  return box.classList.contains('wide') ? 'wide' : 'scroll';
}

/** A toolbar button (mdv's `button`). */
export function barButton(
  doc: Document,
  label: string,
  title: string,
  cls: string,
): HTMLButtonElement {
  const b = el(doc, 'button', { type: 'button', textContent: label, title, className: cls });
  b.setAttribute('aria-label', title);
  return b;
}

export class CodeBlocks implements Feature {
  private page!: Page;
  private mode: CodeMode = 'scroll';
  /** Blocks set up here (toolbar added once). */
  private readonly boxes = new WeakSet<Element>();
  /** Blocks set up so far (tests). */
  setups = 0;

  constructor(
    private readonly overflow: Overflow,
    private readonly highlighter: Highlighter,
  ) {}

  init(page: Page): void {
    this.page = page;
    page.article.addEventListener('click', (e) => {
      const button = (e.target as Element).closest?.('.code > .bar > button');
      const box = button?.parentElement?.parentElement;
      if (!button || !box || !this.boxes.has(box)) return;
      if (button.classList.contains('copy-btn')) void this.copy(box, button);
      else {
        const mode = button.classList.contains('wrap-btn') ? 'wrap' : 'wide';
        setCodeMode(box, codeModeOf(box) === mode ? 'scroll' : mode);
        this.overflow.markAll();
      }
    });
  }

  blocksInserted(elements: Element[]): void {
    for (const e of elements) {
      if (e.matches('div.code')) this.setup(e);
      else for (const box of e.querySelectorAll('div.code')) this.setup(box);
    }
    this.highlighter.settle();
  }

  prefsChanged(prefs: PreviewPrefs): void {
    this.page.root.classList.toggle('ln', prefs.lineNumbers);
    // Only a change of the mode itself resets the blocks (any setting change
    // pushes all the prefs): per-block choices survive the rest.
    if (prefs.codeMode === this.mode) return;
    this.mode = prefs.codeMode;
    for (const box of this.page.article.querySelectorAll('.code'))
      if (this.boxes.has(box)) setCodeMode(box, this.mode);
    this.overflow.markAll();
  }

  private setup(box: Element): void {
    const pre = box.querySelector(':scope > pre');
    const code = pre?.querySelector(':scope > code');
    if (!pre || !(code instanceof HTMLElement) || this.boxes.has(box)) return;
    this.boxes.add(box);
    this.setups++;
    const doc = this.page.doc;
    const nums = el(doc, 'span', {
      className: 'lnums',
      textContent: lineNumbers((box as HTMLElement).dataset.lines, code.textContent),
    });
    nums.setAttribute('aria-hidden', 'true');
    pre.prepend(nums);
    const bar = el(
      doc,
      'div',
      { className: 'bar' },
      barButton(doc, 'Wrap', 'Toggle line wrapping', 'wrap-btn'),
      barButton(doc, 'Expand', 'Toggle full width', 'wide-btn'),
      barButton(doc, 'Copy', 'Copy code', 'copy-btn'),
    );
    const lang = code.dataset.lang;
    if (lang) bar.append(el(doc, 'span', { className: 'lang', textContent: lang }));
    box.prepend(bar);
    setCodeMode(box, this.mode);
    this.overflow.watch(box);
    this.highlighter.add(code);
  }

  private async copy(box: Element, button: Element): Promise<void> {
    const code = box.querySelector(':scope > pre > code');
    await copyText(this.page.doc, code?.textContent ?? '');
    button.textContent = 'Copied';
    setTimeout(() => (button.textContent = 'Copy'), COPIED_MS);
  }
}
