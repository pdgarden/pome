/**
 * Editor ↔ preview scroll mapping (EDITOR_SPEC §9), pure: no DOM, no
 * CodeMirror. `scroll-sync.ts` feeds it the preview's block position table
 * and the editor's line blocks.
 *
 * Source lines are fractional (`12.5` = halfway through line 12). The
 * preview side is a list of anchor points (source line ↔ page y): each
 * positioned top-level block gives its top (first line) and its bottom
 * (line after its last one); the page start and end close the list. Between
 * two anchors the mapping is linear, so the gaps (blank lines, margins) map
 * smoothly too.
 */

export interface MapAnchor {
  /** Source line (1-based, fractional). */
  line: number;
  /** Page y, px. */
  y: number;
}

/** What the mapping reads from a block of the position table. */
export interface PositionedBlock {
  top: number;
  height: number;
  /** First / last source line (1-based, inclusive); `0` = no position. */
  line: number;
  end: number;
}

/**
 * Anchor points of the preview, in increasing line and y. Blocks without a
 * line are skipped, and so is any point going backwards (it would make the
 * mapping non-monotonic).
 *
 * @param lines line count of the document (the page end maps to the line after it)
 * @param pageHeight scrollable height of the page
 */
export function buildAnchors(
  table: readonly PositionedBlock[],
  lines: number,
  pageHeight: number,
): MapAnchor[] {
  const pts: MapAnchor[] = [{ line: 1, y: 0 }];
  const push = (line: number, y: number): void => {
    const last = pts[pts.length - 1] as MapAnchor;
    if (line < last.line || y < last.y) return;
    if (line === last.line && y === last.y) return;
    pts.push({ line, y });
  };
  for (const b of table) {
    if (b.line <= 0) continue;
    push(b.line, b.top);
    push(Math.max(b.end, b.line) + 1, b.top + b.height);
  }
  push(lines + 1, pageHeight);
  return pts;
}

/** Index of the last anchor whose `key` is ≤ `v` (binary search), `0` if none. */
function lastAtOrBefore(pts: readonly MapAnchor[], key: 'line' | 'y', v: number): number {
  let lo = 0;
  let hi = pts.length; // first index with key > v
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((pts[mid] as MapAnchor)[key] <= v) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(lo - 1, 0);
}

function interpolate(
  pts: readonly MapAnchor[],
  from: 'line' | 'y',
  to: 'line' | 'y',
  v: number,
): number {
  if (!pts.length) return 0;
  const i = lastAtOrBefore(pts, from, v);
  const a = pts[i] as MapAnchor;
  const b = pts[i + 1];
  if (!b) return a[to];
  const span = b[from] - a[from];
  if (span <= 0) return a[to];
  const f = Math.min(Math.max((v - a[from]) / span, 0), 1);
  return a[to] + f * (b[to] - a[to]);
}

/** Page y of a source line. */
export function lineToY(pts: readonly MapAnchor[], line: number): number {
  return interpolate(pts, 'line', 'y', line);
}

/** Source line at a page y. */
export function yToLine(pts: readonly MapAnchor[], y: number): number {
  return interpolate(pts, 'y', 'line', y);
}

/** A scrollable pane as the mapping sees it. */
export interface ScrollState {
  /** `scrollTop`. */
  top: number;
  /** Largest `scrollTop` (`scrollHeight - clientHeight`), `0` when it can't scroll. */
  max: number;
  /** Viewport height. */
  height: number;
}

/**
 * The follower's `scrollTop` for the driver's: `map` turns a driver
 * `scrollTop` into a follower one (top of view ↔ top of view). Both panes
 * reach their top and bottom together: within one screen of either end of
 * the driver, the follower's offset to the mapping is eased out linearly
 * (continuous, no jump at the edge). A follower that can't scroll stays at 0.
 */
export function follow(
  driver: ScrollState,
  followerMax: number,
  map: (top: number) => number,
): number {
  if (followerMax <= 0) return 0;
  let y = map(driver.top);
  const zone = Math.min(driver.height, driver.max / 2);
  if (zone > 0) {
    if (driver.top < zone) y -= map(0) * (1 - driver.top / zone);
    const d = driver.max - driver.top;
    if (d < zone) y += (followerMax - map(driver.max)) * (1 - d / zone);
  }
  if (driver.top <= 0) y = 0;
  else if (driver.top >= driver.max) y = followerMax;
  return Math.min(Math.max(y, 0), followerMax);
}

/**
 * Cursor sync (§9): the preview `scrollTop` that brings the page range
 * `[y0, y1]` (the cursor's source line) into view, or `null` when it is
 * already visible. A range taller than the view counts as visible when it
 * covers part of it. When it moves, the range starts at a third of the view.
 */
export function revealTop(y0: number, y1: number, view: ScrollState): number | null {
  const margin = Math.min(24, view.height / 8);
  const top = view.top + margin;
  const bottom = view.top + view.height - margin;
  if (y0 >= top && y1 <= bottom) return null;
  if (y1 - y0 > bottom - top && y0 < bottom && y1 > top) return null;
  const target = Math.min(Math.max(y0 - view.height / 3, 0), view.max);
  return Math.abs(target - view.top) < 1 ? null : target;
}

export type Side = 'editor' | 'preview';

/**
 * Driver lock (§9): the pane the user scrolls drives; the other pane's
 * scroll events are ignored until `ms` after the driver's last user scroll
 * (momentum keeps refreshing it, so the follower never takes over mid-fling).
 */
export class DriverLock {
  private side: Side | null = null;
  private until = -Infinity;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly ms = 100,
  ) {}

  /** A user scroll on `side`: `true` if it drives, `false` while the other side holds the lock. */
  user(side: Side): boolean {
    const t = this.now();
    if (this.side !== null && this.side !== side && t < this.until) return false;
    this.side = side;
    this.until = t + this.ms;
    return true;
  }

  /** The side holding the lock now, `null` once released. */
  holder(): Side | null {
    return this.now() < this.until ? this.side : null;
  }
}

/**
 * Tells our own `scrollTop` assignments from user scrolls: the value read
 * back after setting is remembered, and the next scroll event at that
 * position is its echo. Any other scroll event clears it.
 */
export class ScrollEcho {
  private expected = Number.NaN;

  set(top: number): void {
    this.expected = top;
  }

  /** `true` if a scroll event at `top` is the echo of our own scroll. */
  isEcho(top: number): boolean {
    const echo = Math.abs(top - this.expected) < 1;
    if (!echo) this.expected = Number.NaN;
    return echo;
  }
}
