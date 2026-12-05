/**
 * Block position table (EDITOR_SPEC §13.1): top and height of each top-level
 * block in page coordinates, with its source lines. Rebuilt on first read
 * after the layout changed (a render, the `ResizeObserver`, a resize), so
 * per-frame readers (TOC active section, scroll sync of step 16) never
 * measure the DOM in a scroll handler.
 */

export interface BlockPosition {
  el: Element;
  /** Top, px from the top of the page. */
  top: number;
  height: number;
  /** Source lines (1-based, inclusive). */
  line: number;
  end: number;
}

/** Index of the first entry whose bottom is below `y` (binary search), `-1` if empty. */
export function blockAt(table: readonly BlockPosition[], y: number): number {
  if (!table.length) return -1;
  let lo = 0;
  let hi = table.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const e = table[mid] as BlockPosition;
    if (e.top + e.height > y) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Index of the last entry whose first line is ≤ `line` (binary search), `-1` if none. */
export function blockOfLine(table: readonly BlockPosition[], line: number): number {
  let lo = 0;
  let hi = table.length; // first index with line > target
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((table[mid] as BlockPosition).line <= line) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export class Positions {
  private table: BlockPosition[] = [];
  private readonly index = new Map<Element, number>();
  private dirty = true;
  /** Rebuilds so far (tests, perf). */
  builds = 0;

  constructor(
    private readonly elements: () => Element[],
    private readonly scrollTop: () => number,
  ) {}

  /** The layout changed: rebuilt on the next read. */
  invalidate(): void {
    this.dirty = true;
  }

  get valid(): boolean {
    return !this.dirty;
  }

  /** The table, rebuilt first if the layout changed since the last read. */
  get(): readonly BlockPosition[] {
    if (this.dirty) this.rebuild();
    return this.table;
  }

  /** Index of a top-level block in the table, `-1` if it isn't one. */
  indexOf(el: Element): number {
    this.get();
    return this.index.get(el) ?? -1;
  }

  private rebuild(): void {
    this.dirty = false;
    this.builds++;
    const st = this.scrollTop();
    this.index.clear();
    this.table = this.elements().map((el, i) => {
      this.index.set(el, i);
      const r = el.getBoundingClientRect();
      const line = Number(el.getAttribute('data-src-line')) || 0;
      const end = Number(el.getAttribute('data-src-end')) || line;
      return { el, top: r.top + st, height: r.height, line, end: Math.max(end, line) };
    });
  }
}
