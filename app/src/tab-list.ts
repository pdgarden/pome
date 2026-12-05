/**
 * The tabs of a window as a list (EDITOR_SPEC §4.1, §4.2), without any DOM
 * or editor: order, active tab, most-recently-used order, and the rules for
 * where a tab opens and which one becomes active when one closes (VS Code's).
 */

export class TabList<T extends { id: string }> {
  private order: T[] = [];
  /** Ids, most recently activated first. */
  private mru: string[] = [];
  private activeId: string | null = null;

  get tabs(): readonly T[] {
    return this.order;
  }

  get size(): number {
    return this.order.length;
  }

  get active(): T | null {
    return this.activeId === null ? null : (this.get(this.activeId) ?? null);
  }

  /** Ids, most recently used first. */
  get recent(): readonly string[] {
    return this.mru;
  }

  get(id: string): T | undefined {
    return this.order.find((t) => t.id === id);
  }

  indexOf(id: string): number {
    return this.order.findIndex((t) => t.id === id);
  }

  /** The first tab matching `f` (a file already open, §4.2). */
  find(f: (t: T) => boolean): T | undefined {
    return this.order.find(f);
  }

  /**
   * Adds `tab` right after the active one (at the end when none), or in place
   * of `replace` (an empty unmodified untitled tab, §4.2). Doesn't activate it.
   */
  insert(tab: T, replace?: string): void {
    const r = replace === undefined ? -1 : this.indexOf(replace);
    if (r >= 0) {
      this.order.splice(r, 1, tab);
      this.mru = this.mru.filter((id) => id !== replace);
      if (this.activeId === replace) this.activeId = null;
      return;
    }
    const a = this.activeId === null ? -1 : this.indexOf(this.activeId);
    // After the active tab, after the tabs inserted after it before (in order).
    const at = a < 0 ? this.order.length : a + 1 + this.insertedAfterActive;
    this.order.splice(at, 0, tab);
    if (a >= 0) this.insertedAfterActive++;
  }

  /** Adds `tab` at `index` (clamped): a reopened tab goes back to its place. */
  insertAt(tab: T, index: number): void {
    this.order.splice(Math.min(Math.max(index, 0), this.order.length), 0, tab);
  }

  /** Tabs opened after the active one since it was activated (keeps their order). */
  private insertedAfterActive = 0;

  activate(id: string): T | undefined {
    const t = this.get(id);
    if (!t) return undefined;
    if (this.activeId !== id) this.insertedAfterActive = 0;
    this.activeId = id;
    this.mru = [id, ...this.mru.filter((x) => x !== id)];
    return t;
  }

  /**
   * Removes a tab; returns the tab to activate if it was the active one: the
   * most recently used of the others (VS Code's default), else `null`.
   */
  remove(id: string): T | null {
    const i = this.indexOf(id);
    if (i < 0) return null;
    this.order.splice(i, 1);
    this.mru = this.mru.filter((x) => x !== id);
    if (this.activeId !== id) return null;
    this.activeId = null;
    const next = this.mru[0] ?? this.order[Math.min(i, this.order.length - 1)]?.id;
    return next === undefined ? null : (this.get(next) ?? null);
  }

  /** The tab `step` places away from the active one, wrapping (next / previous tab). */
  neighbour(step: number): T | undefined {
    const n = this.order.length;
    if (!n) return undefined;
    const a = this.activeId === null ? 0 : this.indexOf(this.activeId);
    return this.order[(((a + step) % n) + n) % n];
  }

  /** Go to tab `n` (1-based); 9 = the last tab (VS Code). */
  nth(n: number): T | undefined {
    if (n === 9) return this.order[this.order.length - 1];
    return this.order[n - 1];
  }

  /** Moves a tab by `step` places (clamped); `true` if it moved. */
  move(id: string, step: number): boolean {
    const i = this.indexOf(id);
    if (i < 0) return false;
    const to = Math.min(Math.max(i + step, 0), this.order.length - 1);
    return this.moveTo(id, to);
  }

  /** Moves a tab to index `to` (drag to reorder). */
  moveTo(id: string, to: number): boolean {
    const i = this.indexOf(id);
    if (i < 0 || to === i || to < 0 || to >= this.order.length) return false;
    const [t] = this.order.splice(i, 1);
    if (t) this.order.splice(to, 0, t);
    return true;
  }
}

/**
 * Tabs whose preview is released (§13.1): those with one that are not among
 * the `keep` most recently used.
 */
export function previewsToRelease(
  recent: readonly string[],
  withPreview: readonly string[],
  keep: number,
): string[] {
  const kept = new Set(recent.slice(0, keep));
  return withPreview.filter((id) => !kept.has(id));
}

/** A closed tab, for "Reopen closed tab" (§4.1): its file and place. */
export interface ClosedTab {
  path: string;
  /** Its index in the tab bar when closed. */
  index: number;
}

/** Closed tabs, most recent last, at most `max` (in memory; §11 keeps paths). */
export class ClosedTabs {
  private list: ClosedTab[] = [];
  constructor(private readonly max = 20) {}

  push(t: ClosedTab): void {
    this.list = [...this.list.filter((x) => x.path !== t.path), t].slice(-this.max);
  }

  /** The most recently closed one whose file isn't open (`isOpen`). */
  pop(isOpen: (path: string) => boolean = () => false): ClosedTab | undefined {
    let t = this.list.pop();
    while (t && isOpen(t.path)) t = this.list.pop();
    return t;
  }

  get size(): number {
    return this.list.length;
  }
}
