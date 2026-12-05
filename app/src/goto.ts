/**
 * Go to line (`Ctrl+G`) and go to heading (`Mod+Shift+O`), EDITOR_SPEC §5.6:
 * quick picks that move the cursor while browsing (the preview follows through
 * cursor sync, §9), land on `Enter` leaving a history stop, and put everything
 * back on `Esc`. Loaded on first use.
 */
import { EditorSelection, type EditorState, type Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { jumpTo, sourceHeadings, type SourceHeading } from './headings';
import { noStop } from './nav-history';
import { quickPick, type QuickPickItem } from './quick-pick';

/** `120`, `120:5`, `120,5`, `:120` → 1-based line / column (column `null` when absent). */
export function parseLineCol(text: string): { line: number; col: number | null } | null {
  const m = /^\s*:?\s*(\d+)\s*(?:[:,]\s*(\d+)\s*)?$/.exec(text);
  if (!m) return null;
  return { line: Number(m[1]), col: m[2] === undefined ? null : Number(m[2]) };
}

/** The document offset of `line:col`, both clamped into the document (§5.6). */
export function clampedPosition(doc: Text, line: number, col: number | null): number {
  const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
  const c = Math.min(Math.max((col ?? 1) - 1, 0), l.length);
  return l.from + c;
}

export interface GotoOptions {
  restoreFocus: () => void;
  perfLog: (line: string) => void;
}

/** Saved before browsing, put back on `Esc`. */
function snapshot(view: EditorView): () => void {
  const selection = view.state.selection;
  const top = view.scrollDOM.scrollTop;
  return () => {
    view.dispatch({ selection, annotations: noStop.of(true), userEvent: 'select' });
    view.scrollDOM.scrollTop = top;
  };
}

/** Moves the cursor while browsing: no history stop. */
function preview(view: EditorView, pos: number, y: 'start' | 'center'): void {
  view.dispatch({
    selection: EditorSelection.cursor(pos),
    effects: EditorView.scrollIntoView(
      pos,
      y === 'start' ? { y: 'start', yMargin: 48 } : { y: 'center' },
    ),
    annotations: noStop.of(true),
    userEvent: 'select',
  });
}

export async function goToLine(view: EditorView, o: GotoOptions): Promise<void> {
  const restore = snapshot(view);
  const start = view.state.selection.main.head;
  const doc = view.state.doc;
  const current = doc.lineAt(start).number;
  const item = (q: string): QuickPickItem<number | null>[] => {
    const p = parseLineCol(q);
    if (!p)
      return [
        {
          label: `Current line: ${current} of ${doc.lines}. Type a line number, then “:column”, to go to.`,
          value: null,
        },
      ];
    const line = Math.min(Math.max(p.line, 1), doc.lines);
    return [
      {
        label: `Go to line ${line}${p.col !== null ? `, column ${p.col}` : ''}`,
        value: clampedPosition(doc, p.line, p.col),
      },
    ];
  };
  let moved = false;
  const pos = await quickPick(item, {
    placeholder: ':line[:column]',
    title: 'Go to line',
    restoreFocus: o.restoreFocus,
    onActive: (i) => {
      if (i?.value === null || i?.value === undefined) return;
      moved = true;
      preview(view, i.value, 'center');
    },
  });
  if (pos === undefined || pos === null) {
    if (moved) restore();
    return;
  }
  finish(view, pos, start, 'center');
  o.perfLog(`goto · line ${view.state.doc.lineAt(pos).number}`);
}

/** The cursor on `pos`, a history stop at `from` (the position before browsing). */
function finish(view: EditorView, pos: number, from: number, y: 'start' | 'center'): void {
  // The stop is the position before browsing, not the previewed one.
  const before = view.state.update({ selection: EditorSelection.cursor(from) }).state;
  view.dispatch(jumpTo(before, pos, y));
}

/** The heading whose section holds `line`: the last one at or before it. */
export function headingAtLine(
  headings: readonly SourceHeading[],
  line: number,
): SourceHeading | undefined {
  return headings.findLast((h) => h.line <= line);
}

export function headingItems(headings: readonly SourceHeading[]): QuickPickItem<SourceHeading>[] {
  const top = Math.min(...headings.map((h) => h.level));
  return headings.map((h) => ({
    label: h.text || '(empty heading)',
    description: `H${h.level}`,
    indent: h.level - top,
    value: h,
  }));
}

export async function goToHeading(
  view: EditorView,
  o: GotoOptions & { toast: (m: string) => void },
): Promise<void> {
  const state: EditorState = view.state;
  const headings = sourceHeadings(state);
  if (!headings.length) {
    o.toast('No headings in this document');
    return;
  }
  const restore = snapshot(view);
  const start = state.selection.main.head;
  let moved = false;
  const h = await quickPick(headingItems(headings), {
    placeholder: 'Go to heading',
    title: 'Go to heading',
    restoreFocus: o.restoreFocus,
    active: headingAtLine(headings, state.doc.lineAt(start).number),
    onActive: (i) => {
      if (!i) return;
      // The first highlighted item is the cursor's own section: nothing moves yet.
      if (!moved && i.value === headingAtLine(headings, state.doc.lineAt(start).number)) return;
      moved = true;
      preview(view, i.value.from, 'start');
    },
  });
  if (!h) {
    if (moved) restore();
    return;
  }
  finish(view, h.from, start, 'start');
  o.perfLog(`goto · heading line ${h.line}`);
}
