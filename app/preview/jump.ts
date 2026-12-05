/**
 * Jump to source (EDITOR_SPEC §9), preview side: `Mod+Click` on non-link
 * content in the article sends the clicked element's source lines and the
 * clicked word to the app, which moves the editor cursor there
 * (`app/src/jump.ts`).
 *
 * Plain clicks keep their meaning (links, anchors, footnotes, zoom, code bar
 * buttons), double / triple clicks the native word / paragraph selection
 * (step 26: copying text no longer switches to Split); `Mod+Click` on a link
 * still follows it. Overlays outside the
 * article (zoom viewer, help, find, toolbar, TOC, minimap, footnote popover)
 * are never targets.
 */
import type { JumpRequest } from '../src/jump';
import { isWordChar } from '../src/jump';
import { isMac } from '../src/webview-guard';
import type { Feature, Page } from './page';

/** Inside the article but not a jump target: controls and links. */
const IGNORE = '.code > .bar, button, input, select, textarea, label, a[href], area[href]';
/** Rendered math and diagrams: their text isn't the source's, so the block start. */
const OPAQUE = '.math, math, .mermaid, .mermaid-svg';

/** A caret position (text node or element + offset). */
export interface Caret {
  node: Node;
  offset: number;
}

/**
 * The element whose source lines a click at `target` jumps to: the deepest
 * one with `data-src-line` holding it, inside the article; `null` for
 * targets that keep their own meaning or are outside the article.
 */
export function jumpElement(target: EventTarget | null, article: Element): Element | null {
  if (!(target instanceof Element) || !article.contains(target)) return null;
  if (target.closest(IGNORE)) return null;
  const el = target.closest('[data-src-line]');
  return el && article.contains(el) ? el : null;
}

/** The word (letters and digits) at or just before `offset`, with its start. */
export function wordAt(text: string, offset: number): { word: string; start: number } | null {
  let i = offset;
  if (!isWordChar(text, i)) {
    if (!isWordChar(text, i - 1)) return null;
    i--;
  }
  let start = i;
  let end = i + 1;
  while (isWordChar(text, start - 1)) start--;
  while (isWordChar(text, end)) end++;
  return { word: text.slice(start, end), start };
}

/** Length of `root`'s text before the caret, `null` if the caret isn't inside it. */
export function textBefore(root: Node, caret: Caret): number | null {
  if (!root.contains(caret.node)) return null;
  const doc = root.ownerDocument;
  if (!doc) return null;
  const r = doc.createRange();
  r.setStart(root, 0);
  r.setEnd(caret.node, caret.offset);
  return r.toString().length;
}

function lines(el: Element): [number, number] {
  const line = Number(el.getAttribute('data-src-line')) || 0;
  const end = Number(el.getAttribute('data-src-end')) || line;
  return [line, Math.max(end, line)];
}

/** The word under the caret in `root`'s text, with its fraction (word middle / text length). */
function wordIn(root: Node, caret: Caret | null): { word: string | null; fraction: number } {
  const text = root.textContent ?? '';
  const off = caret ? textBefore(root, caret) : null;
  const w = off === null ? null : wordAt(text, off);
  if (!w) return { word: null, fraction: 0 };
  return { word: w.word, fraction: (w.start + w.word.length / 2) / Math.max(text.length, 1) };
}

/** A code block: the clicked code line, and the word in it. */
function codeRequest(box: Element, caret: Caret | null, line: number, end: number): JumpRequest {
  const code = box.querySelector(':scope > pre > code');
  const nums = box.querySelector(':scope > pre > .lnums');
  const start: JumpRequest = { line, end: line, word: null, fraction: 0 };
  const inCode = code && caret ? textBefore(code, caret) : null;
  const inNums = nums && caret && inCode === null ? textBefore(nums, caret) : null;
  const root = inCode !== null ? code : inNums !== null ? nums : null;
  const off = inCode ?? inNums;
  if (!root || off === null) return start;
  // The code's final newline ends its last line: a click below it is on that line.
  const text = (root.textContent ?? '').replace(/\n$/, '');
  const before = text.slice(0, Math.min(off, text.length));
  const index = before.split('\n').length - 1;
  // A fenced block spans more lines than its code (the fences); an indented one doesn't.
  const count = Number((box as HTMLElement).dataset.lines) || 0;
  const fence = count && end - line + 1 <= count ? 0 : 1;
  const target = Math.min(line + fence + index, end);
  if (root !== code) return { line: target, end: target, word: null, fraction: 0 };
  const lineStart = before.lastIndexOf('\n') + 1;
  const lineEnd = text.indexOf('\n', lineStart);
  const lineText = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  const w = wordAt(lineText, before.length - lineStart);
  return {
    line: target,
    end: target,
    word: w?.word ?? null,
    fraction: w ? (w.start + w.word.length / 2) / Math.max(lineText.length, 1) : 0,
  };
}

/** The jump for a click on `target` (inside `el`, its jump element) at `caret`. */
export function jumpRequest(el: Element, target: Element, caret: Caret | null): JumpRequest {
  const [line, end] = lines(el);
  if (el.matches('div.code')) return codeRequest(el, caret, line, end);
  if (target.closest(OPAQUE)) return { line, end, word: null, fraction: 0 };
  const req: JumpRequest = { line, end, ...wordIn(el, caret) };
  if (el instanceof HTMLTableCellElement || el.matches('td, th'))
    req.cell = (el as HTMLTableCellElement).cellIndex;
  return req;
}

/** The caret at a point: WebKit's `caretRangeFromPoint`, or the standard API. */
function caretAt(doc: Document, x: number, y: number): Caret | null {
  const d = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  if (typeof d.caretRangeFromPoint === 'function') {
    const r = d.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  const p = d.caretPositionFromPoint?.(x, y);
  return p ? { node: p.offsetNode, offset: p.offset } : null;
}

export class Jump implements Feature {
  private page!: Page;
  private readonly mac = isMac();

  init(page: Page): void {
    this.page = page;
    const doc = page.doc;
    // Capture: before the zoom viewer, code buttons… see a `Mod+Click`.
    doc.addEventListener(
      'click',
      (e) => {
        if (e.button !== 0 || !(this.mac ? e.metaKey : e.ctrlKey)) return;
        if (!this.jump(e)) return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  }

  /** Sends the jump for a mouse event; `false` when it isn't a target. */
  private jump(e: MouseEvent): boolean {
    const el = jumpElement(e.target, this.page.article);
    const app = this.page.app();
    if (!el || !app || !(e.target instanceof Element)) return false;
    const caret = caretAt(this.page.doc, e.clientX, e.clientY);
    app.jumpToSource(jumpRequest(el, e.target, caret));
    return true;
  }
}
