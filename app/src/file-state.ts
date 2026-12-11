/**
 * Per-file state (EDITOR_SPEC §11): view (and Zen), selections, scroll, folds, preview
 * scroll, remembered for the last 500 files (`state.rs`) and restored when
 * the file is opened again; `pome f.md:5` wins for the cursor.
 */
import { foldedRanges, foldEffect } from '@codemirror/language';
import { EditorSelection, EditorState, type StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { VIEWS, type View } from './layout';

export interface FileState {
  view?: View;
  /** In Zen (§4.1), a toggle over Editor or Rich (`view`). */
  zen?: boolean;
  /** Offsets, main selection first. */
  selections?: { anchor: number; head: number }[];
  /** 1-based first visible editor line. */
  scrollLine?: number;
  folds?: [number, number][];
  /** Source line at the top of the preview (fractional). */
  previewLine?: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Keeps what is well-formed of a remembered state (it comes from disk). */
export function sanitize(raw: unknown): FileState {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const s: FileState = {};
  if (typeof r.view === 'string' && (VIEWS as readonly string[]).includes(r.view))
    s.view = r.view as View;
  // Before Rich gate G1, Zen was a view: `zen` held the view it was entered
  // from and `view` the one shown (Editor or Rich), which stays.
  if (r.zen === true || (typeof r.zen === 'string' && (VIEWS as readonly string[]).includes(r.zen)))
    s.zen = true;
  if (Array.isArray(r.selections)) {
    const sel = r.selections.filter(
      (x): x is { anchor: number; head: number } =>
        typeof x === 'object' && x !== null && isNum(x.anchor) && isNum(x.head),
    );
    if (sel.length) s.selections = sel.map(({ anchor, head }) => ({ anchor, head }));
  }
  if (isNum(r.scrollLine)) s.scrollLine = r.scrollLine;
  if (Array.isArray(r.folds))
    s.folds = r.folds.filter(
      (f): f is [number, number] =>
        Array.isArray(f) && f.length === 2 && isNum(f[0]) && isNum(f[1]) && f[0] < f[1],
    );
  if (isNum(r.previewLine)) s.previewLine = r.previewLine;
  return s;
}

/** Selections and folds of an editor state. */
export function captureEditor(state: EditorState): Pick<FileState, 'selections' | 'folds'> {
  const { ranges, mainIndex } = state.selection;
  const main = ranges[mainIndex];
  const ordered = main ? [main, ...ranges.filter((_, i) => i !== mainIndex)] : [...ranges];
  const folds: [number, number][] = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folds.push([from, to]);
  });
  return { selections: ordered.map((r) => ({ anchor: r.anchor, head: r.head })), folds };
}

/**
 * The transaction spec restoring selections (unless the command line gave a
 * cursor) and folds, clamped to the current text (the file may have changed
 * since).
 */
export function restoreSpec(
  state: EditorState,
  s: FileState,
  keepCursor: boolean,
): { selection?: EditorSelection; effects: StateEffect<unknown>[] } {
  const len = state.doc.length;
  const clamp = (n: number): number => Math.min(Math.max(Math.round(n), 0), len);
  const effects: StateEffect<unknown>[] = [];
  for (const [from, to] of s.folds ?? []) {
    const f = clamp(from);
    const t = clamp(to);
    if (f < t) effects.push(foldEffect.of({ from: f, to: t }));
  }
  const sel = s.selections;
  if (keepCursor || !sel?.length) return { effects };
  const ranges = sel.map((r) => EditorSelection.range(clamp(r.anchor), clamp(r.head)));
  return {
    selection: EditorSelection.create(
      state.facet(EditorState.allowMultipleSelections) ? ranges : ranges.slice(0, 1),
      0,
    ),
    effects,
  };
}

/** 1-based line at the top of the editor's viewport. */
export function topLine(view: EditorView): number {
  const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
  return view.state.doc.lineAt(block.from).number;
}

/** Scroll effect putting `line` at the top of the viewport. */
export function scrollToLineEffect(state: EditorState, line: number): StateEffect<unknown> {
  const l = state.doc.line(Math.min(Math.max(Math.round(line), 1), state.doc.lines));
  return EditorView.scrollIntoView(l.from, { y: 'start' });
}
