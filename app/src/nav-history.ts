/**
 * Back / forward in cursor history (EDITOR_SPEC §5.6), within the document;
 * across tabs, `cross-nav.ts` takes over when these stops run out. A stop = the cursor
 * position left by a jump: go to line / heading, next / previous heading,
 * follow anchor, jump to source, the find panel's first jump, or any cursor
 * move of more than 10 lines (VS Code). Stops follow edits (mapped), at most
 * 50; a new stop drops the forward list.
 */
import {
  Annotation,
  EditorSelection,
  type EditorState,
  type StateCommand,
  StateEffect,
  StateField,
  type Transaction,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export const MAX_STOPS = 50;
/** A cursor move longer than this many lines leaves a stop. */
export const LONG_MOVE = 10;

export interface NavHistory {
  /** Oldest first: back goes to the last one. */
  back: readonly number[];
  forward: readonly number[];
}

const EMPTY: NavHistory = { back: [], forward: [] };

/** Records `pos` (where the cursor was) as a stop: put on a jump's transaction. */
export const recordStop = StateEffect.define<number>();
const setHistory = StateEffect.define<NavHistory>();
/** The move is back / forward itself: no stop. */
const navigating = Annotation.define<boolean>();
/** A move that never leaves a stop by its length (find steps after the first). */
export const noStop = Annotation.define<boolean>();

function push(h: NavHistory, pos: number, state: EditorState): NavHistory {
  const last = h.back[h.back.length - 1];
  const line = (p: number): number => state.doc.lineAt(Math.min(p, state.doc.length)).number;
  if (last !== undefined && line(last) === line(pos)) return { back: h.back, forward: [] };
  return { back: [...h.back, pos].slice(-MAX_STOPS), forward: [] };
}

function stopOf(tr: Transaction): number | null {
  for (const e of tr.effects) if (e.is(recordStop)) return e.value;
  if (!tr.selection || tr.docChanged || !tr.isUserEvent('select') || tr.annotation(noStop))
    return null;
  const doc = tr.startState.doc;
  const before = tr.startState.selection.main.head;
  const after = tr.newSelection.main.head;
  const moved = Math.abs(doc.lineAt(after).number - doc.lineAt(before).number);
  return moved > LONG_MOVE ? before : null;
}

export const navHistory = StateField.define<NavHistory>({
  create: () => EMPTY,
  update(value, tr) {
    let h = value;
    if (tr.docChanged) {
      const map = (ps: readonly number[]): number[] => ps.map((p) => tr.changes.mapPos(p, 1));
      h = { back: map(h.back), forward: map(h.forward) };
    }
    for (const e of tr.effects) if (e.is(setHistory)) h = e.value;
    if (tr.annotation(navigating)) return h;
    const stop = stopOf(tr);
    // Mapped into the new document: an edit can share the transaction.
    return stop === null ? h : push(h, tr.changes.mapPos(stop, 1), tr.state);
  },
});

export function navState(state: EditorState): NavHistory {
  return state.field(navHistory, false) ?? EMPTY;
}

/** Moves back (`-1`) or forward (`1`) through the stops; `false` when there is none. */
function travel(dir: -1 | 1): StateCommand {
  return ({ state, dispatch }) => {
    const h = navState(state);
    const from = [...(dir < 0 ? h.back : h.forward)];
    const to = [...(dir < 0 ? h.forward : h.back)];
    const here = state.selection.main.head;
    const lineOf = (p: number): number => state.doc.lineAt(Math.min(p, state.doc.length)).number;
    let target: number | undefined;
    // A stop on the cursor's own line goes nowhere: skip it.
    do target = from.pop();
    while (target !== undefined && lineOf(target) === lineOf(here));
    if (target === undefined) return false;
    to.push(here);
    const pos = Math.min(target, state.doc.length);
    const next: NavHistory = dir < 0 ? { back: from, forward: to } : { back: to, forward: from };
    dispatch(
      state.update({
        selection: EditorSelection.cursor(pos),
        effects: [setHistory.of(next), EditorView.scrollIntoView(pos, { y: 'center' })],
        annotations: navigating.of(true),
        userEvent: 'select',
      }),
    );
    return true;
  };
}

export const goBack = travel(-1);
export const goForward = travel(1);
