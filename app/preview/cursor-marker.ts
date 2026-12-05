/**
 * Cursor marker (EDITOR_SPEC §9): a faint bar left of the preview's reading
 * column, beside the element holding the editor cursor's line (list item,
 * table row, nested paragraph, else the top-level block). One element
 * outside the article: never printed, never in find or the minimap, and the
 * diff never sees it. Placed once per frame after a change (cursor line,
 * render, layout), from one or two rects.
 */
import type { Feature, Page } from './page';
import { blockOfLine, type BlockPosition } from './positions';

/** Inner positioned elements a marker never targets (a cell: the row is the unit). */
const SKIP = new Set(['TD', 'TH']);

function range(el: Element): [number, number] {
  const line = Number(el.getAttribute('data-src-line')) || 0;
  const end = Number(el.getAttribute('data-src-end')) || line;
  return [line, Math.max(end, line)];
}

/**
 * The deepest positioned element of `block` whose source lines hold `line`
 * (descendants come after their ancestors in document order, and siblings
 * don't overlap, so it is the last match), else `block` itself.
 */
export function markerTarget(block: Element, line: number): Element {
  let target = block;
  for (const el of block.querySelectorAll('[data-src-line]')) {
    if (SKIP.has(el.tagName)) continue;
    const [from, to] = range(el);
    if (from <= line && line <= to) target = el;
  }
  return target;
}

/**
 * The top-level block whose lines hold `line`, if any. The footnotes section
 * comes last but spans its definitions' lines (out of order): checked apart.
 */
export function blockHolding(
  table: readonly BlockPosition[],
  line: number,
): BlockPosition | undefined {
  const holds = (b: BlockPosition | undefined): b is BlockPosition =>
    b !== undefined && b.line > 0 && b.line <= line && line <= b.end;
  const last = table[table.length - 1];
  const tail = last !== undefined && last.line < (table[table.length - 2]?.line ?? 0);
  // A footnote definition: one of the section's own items holds the line.
  if (tail && holds(last) && markerTarget(last.el, line) !== last.el) return last;
  const b = table[blockOfLine(tail ? table.slice(0, -1) : table, line)];
  return holds(b) ? b : undefined;
}

/** Left of the reading column, px. */
const GAP = 10;

export class CursorMarker implements Feature {
  private page!: Page;
  private bar!: HTMLElement;
  private line: number | null = null;
  private dirty = false;

  init(page: Page): void {
    this.page = page;
    this.bar = page.doc.createElement('div');
    this.bar.id = 'pome-cursor';
    this.bar.setAttribute('aria-hidden', 'true');
    this.bar.hidden = true;
    page.doc.body.append(this.bar);
  }

  /** The editor cursor's line (1-based), `null` = no marker. */
  set(line: number | null): void {
    if (line === this.line) return;
    this.line = line;
    this.changed();
  }

  rendered(): void {
    this.changed();
  }

  layoutChanged(): void {
    this.changed();
  }

  scrolled(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.place();
  }

  private changed(): void {
    this.dirty = true;
    this.page.requestFrame();
  }

  private place(): void {
    const { line, bar, page } = this;
    const table = page.positions.get();
    const block = line === null ? undefined : blockHolding(table, line);
    // A line between blocks (blank line…) has no element.
    if (line === null || !block) {
      bar.hidden = true;
      return;
    }
    const r = markerTarget(block.el, line).getBoundingClientRect();
    if (r.height <= 0) {
      bar.hidden = true;
      return;
    }
    const origin = page.root.getBoundingClientRect();
    const article = page.article.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(page.article).paddingLeft) || 0;
    bar.style.top = `${r.top - origin.top}px`;
    bar.style.height = `${r.height}px`;
    bar.style.left = `${Math.max(article.left + pad - GAP, 2) - origin.left}px`;
    bar.hidden = false;
  }
}
