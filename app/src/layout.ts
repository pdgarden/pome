/**
 * Pane layout (EDITOR_SPEC §6, §14): the window is a small tree of panes.
 * Layouts come from the view state (Editor and Rich: the editor pane alone,
 * Split, Preview);
 * the tree and `computeRects` take any number of panes, so a third pane can
 * be added without a rewrite.
 *
 * Pure functions: `computeRects` gives each visible pane a rectangle; the
 * DOM side positions panes absolutely and never moves them in the tree (an
 * iframe that is moved reloads).
 */

export type PaneId = 'editor' | 'preview';
/** `rich`: the editor pane showing the rendered document (RICH_SPEC §3). */
export type View = 'editor' | 'rich' | 'split' | 'preview';
/** `row` = side by side, `column` = stacked. */
export type Orientation = 'row' | 'column';

export type LayoutNode =
  | { kind: 'pane'; pane: PaneId }
  | { kind: 'split'; orientation: Orientation; ratio: number; children: [LayoutNode, LayoutNode] };

export interface ViewState {
  view: View;
  orientation: Orientation;
  /** Preview first (left / top) instead of the editor. */
  swapped: boolean;
  /** Share of the first child, 0–1. */
  ratio: number;
}

/** Every view (well-formed values of the state and settings). */
export const VIEWS: readonly View[] = ['editor', 'rich', 'split', 'preview'];

/** The pane a single-pane view shows (Split: `null`). */
export function paneOf(view: View): PaneId | null {
  return view === 'split' ? null : view === 'preview' ? 'preview' : 'editor';
}

/** The editor pane is shown (Editor, Rich, Split). */
export function editorShown(view: View): boolean {
  return view !== 'preview';
}

/** The preview pane is shown (Split, Preview). */
export function previewShown(view: View): boolean {
  return view === 'split' || view === 'preview';
}

/**
 * The next view of "View: Cycle Views" (§6): the one after `view` in the
 * `cycleViews` list, the first one from a view not in it. With Rich off, a
 * listed `rich` counts as Editor.
 */
export function nextInCycle(view: View, list: readonly View[], richEnabled: boolean): View {
  const cycle = [...new Set(list.map((v) => (v === 'rich' && !richEnabled ? 'editor' : v)))];
  if (cycle.length === 0) return view;
  const i = cycle.indexOf(view);
  return cycle[(i + 1) % cycle.length] as View;
}

/**
 * The outline panel (EDITOR_SPEC §5.6), in px: its default width and limits
 * (`editor.outlineWidth`), the narrowest window showing it, and the width
 * always left to the text.
 */
export const OUTLINE_WIDTH = 240;
const OUTLINE_RANGE = [180, 400] as const;
export const OUTLINE_MIN_WINDOW = 800;
const OUTLINE_MIN_TEXT = 480;

/** The panel's width in a window of `total` px, for the `wanted` one. */
export function clampOutline(wanted: number, total: number): number {
  const [min, max] = OUTLINE_RANGE;
  return Math.round(Math.max(min, Math.min(wanted, max, total - OUTLINE_MIN_TEXT)));
}

/** Why the outline panel can't show here, or `null`: Editor and Rich only, not in Zen, room for it. */
export function outlineBlocked(view: View, zen: boolean, width: number): string | null {
  if (view !== 'editor' && view !== 'rich') return 'in the Editor and Rich';
  if (zen) return 'not in Zen';
  return width < OUTLINE_MIN_WINDOW ? 'the window is too narrow' : null;
}

/** Minimum pane size along the split axis (§6: 320 px wide; stacked: see DECISIONS). */
export const MIN_PANE = { row: 320, column: 160 } as const;
export const DIVIDER_HIT = 6;

export function layoutTree(s: ViewState): LayoutNode {
  const single = paneOf(s.view);
  if (single) return { kind: 'pane', pane: single };
  const editor: LayoutNode = { kind: 'pane', pane: 'editor' };
  const preview: LayoutNode = { kind: 'pane', pane: 'preview' };
  return {
    kind: 'split',
    orientation: s.orientation,
    ratio: s.ratio,
    children: s.swapped ? [preview, editor] : [editor, preview],
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DividerRect extends Rect {
  orientation: Orientation;
  /** Path of the split node in the tree (child indexes), for dragging. */
  path: number[];
}

export interface Rects {
  panes: Partial<Record<PaneId, Rect>>;
  dividers: DividerRect[];
}

/**
 * First-child size of a split of `total` px: the ratio, clamped so both
 * panes keep `min` when there is room for it (else halved).
 */
export function splitSize(total: number, ratio: number, min: number): number {
  if (total < 2 * min) return Math.round(total / 2);
  return Math.round(Math.min(Math.max(total * ratio, min), total - min));
}

export function computeRects(node: LayoutNode, area: Rect, path: number[] = []): Rects {
  if (node.kind === 'pane') return { panes: { [node.pane]: area }, dividers: [] };
  const row = node.orientation === 'row';
  const total = row ? area.w : area.h;
  const first = splitSize(total, node.ratio, MIN_PANE[node.orientation]);
  const a: Rect = row ? { ...area, w: first } : { ...area, h: first };
  const b: Rect = row
    ? { ...area, x: area.x + first, w: area.w - first }
    : { ...area, y: area.y + first, h: area.h - first };
  const ra = computeRects(node.children[0], a, [...path, 0]);
  const rb = computeRects(node.children[1], b, [...path, 1]);
  const divider: DividerRect = row
    ? { x: b.x - DIVIDER_HIT / 2, y: area.y, w: DIVIDER_HIT, h: area.h, orientation: 'row', path }
    : {
        x: area.x,
        y: b.y - DIVIDER_HIT / 2,
        w: area.w,
        h: DIVIDER_HIT,
        orientation: 'column',
        path,
      };
  return {
    panes: { ...ra.panes, ...rb.panes },
    dividers: [...ra.dividers, divider, ...rb.dividers],
  };
}

/** Panes in reading order (left to right, top to bottom), for `F6`. */
export function paneOrder(node: LayoutNode): PaneId[] {
  return node.kind === 'pane' ? [node.pane] : node.children.flatMap(paneOrder);
}

export type DragResult = { ratio: number } | { collapse: PaneId };

/**
 * Divider drag (§6): `offset` = pointer position from the start of the split
 * along its axis. A pane dragged below its minimum collapses (the view
 * switches to the other pane).
 */
export function dragDivider(s: ViewState, offset: number, total: number): DragResult {
  const min = MIN_PANE[s.orientation];
  const [first, second]: PaneId[] = s.swapped ? ['preview', 'editor'] : ['editor', 'preview'];
  if (total >= 2 * min) {
    if (offset < min) return { collapse: first as PaneId };
    if (total - offset < min) return { collapse: second as PaneId };
  }
  return { ratio: Math.min(Math.max(offset / total, 0), 1) };
}

/** The view left when `pane` collapses: the other pane alone. */
export function viewWithout(pane: PaneId): View {
  return pane === 'editor' ? 'preview' : 'editor';
}

/** §6 `defaultView: auto`: `split` if the window is at least 1100 px wide, else `rich`. */
export function defaultView(windowWidth: number): View {
  return windowWidth >= 1100 ? 'split' : 'rich';
}
