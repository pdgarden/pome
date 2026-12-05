/**
 * Lists (EDITOR_SPEC §5.3): `Enter` continues the item, `Enter` on an empty
 * item ends the list, `Tab` / `Shift+Tab` nest / un-nest, and ordered lists
 * are renumbered after an edit that inserts, deletes, moves or nests items.
 * `StateCommand`s on the markdown syntax tree, tested without a view.
 */
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
} from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  type ChangeSpec,
  EditorState,
  type StateCommand,
  StateEffect,
  Transaction,
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';

function tree(state: EditorState, upTo = state.doc.length): Tree {
  return ensureSyntaxTree(state, upTo, 100) ?? syntaxTree(state);
}

// --- Renumbering -------------------------------------------------------------

const NUMBER = /^(\s*)(\d{1,9})(?=[.)])/;

interface Item {
  /** Offset of the number's first digit. */
  from: number;
  /** Offset after its last digit. */
  to: number;
  value: number;
}

function items(state: EditorState, list: SyntaxNode): Item[] {
  const out: Item[] = [];
  for (let n = list.firstChild; n; n = n.nextSibling) {
    if (n.name !== 'ListItem') continue;
    const m = NUMBER.exec(state.sliceDoc(n.from, n.from + 12));
    if (!m) continue;
    const from = n.from + (m[1]?.length ?? 0);
    out.push({ from, to: from + (m[2]?.length ?? 0), value: Number(m[2]) });
  }
  return out;
}

/** The innermost ordered lists at `pos` and their ordered ancestors. */
function orderedListsAt(t: Tree, pos: number, out: Map<number, SyntaxNode>): void {
  for (const side of [-1, 1] as const) {
    for (let n: SyntaxNode | null = t.resolveInner(pos, side); n; n = n.parent)
      if (n.name === 'OrderedList') out.set(n.from, n);
  }
}

/** The ordered list holding `pos` (innermost), if any. */
function orderedListAt(t: Tree, pos: number): SyntaxNode | null {
  for (let n: SyntaxNode | null = t.resolveInner(pos, 1); n; n = n.parent)
    if (n.name === 'OrderedList') return n;
  return null;
}

/**
 * The number changes that renumber the ordered lists an edit touched
 * (§5.3): numbered from the list's starting number (the start of the list
 * before the edit when there was one), except lists whose items all carried
 * the same number before the edit (`1.` everywhere), which keep it. Nested
 * lists are renumbered independently.
 */
export function renumberChanges(tr: Transaction): ChangeSpec[] {
  const state = tr.state;
  const doc = state.doc;
  const positions: number[] = [];
  tr.changes.iterChangedRanges((_fa, _ta, fromB, toB) => {
    const first = doc.lineAt(fromB);
    const last = doc.lineAt(toB);
    positions.push(fromB, toB, first.from);
    if (first.number > 1) positions.push(doc.line(first.number - 1).from);
    if (last.number < doc.lines) positions.push(doc.line(last.number + 1).from);
  });
  if (!positions.length) return [];
  const t = tree(state, Math.min(doc.length, Math.max(...positions) + 2000));
  const lists = new Map<number, SyntaxNode>();
  for (const p of positions) orderedListsAt(t, p, lists);
  if (!lists.size) return [];
  const old = tree(tr.startState);
  const inverse = tr.changes.invertedDesc;
  const changes: ChangeSpec[] = [];
  for (const list of lists.values()) {
    const its = items(state, list);
    const first = its[0];
    if (!first) continue;
    // The same list before the edit (its first item is still in it): its
    // start number and style. A new list (nested, split) keeps its own.
    const before = orderedListAt(old, inverse.mapPos(first.from, 1));
    let was = before ? items(tr.startState, before) : [];
    const kept = was[0] && tr.changes.mapPos(was[0].from, 1);
    if (kept === undefined || kept < doc.lineAt(list.from).from || kept > list.to) was = [];
    const wasFirst = was[0];
    const uniform = was.length > 1 && was.every((i) => i.value === wasFirst?.value);
    const start = wasFirst ? wasFirst.value : first.value;
    its.forEach((item, i) => {
      const want = uniform ? start : start + i;
      if (item.value !== want) changes.push({ from: item.from, to: item.to, insert: String(want) });
    });
  }
  return changes;
}

/** `tr` with the ordered lists it touched renumbered, as one transaction (one undo step). */
export function withRenumbering(tr: Transaction): Transaction {
  if (!tr.docChanged) return tr;
  const fix = renumberChanges(tr);
  if (!fix.length) return tr;
  const set = tr.state.changes(fix);
  return tr.startState.update({
    changes: tr.changes.compose(set),
    selection: tr.newSelection.map(set),
    effects: StateEffect.mapEffects(tr.effects, set),
    scrollIntoView: tr.scrollIntoView,
    annotations: [
      Transaction.userEvent.of(tr.annotation(Transaction.userEvent) ?? 'input'),
      ...(tr.annotation(Transaction.addToHistory) === false
        ? [Transaction.addToHistory.of(false)]
        : []),
    ],
  });
}

/** `cmd`, then the ordered lists it touched renumbered (§5.3). */
export function renumbering(cmd: StateCommand): StateCommand {
  return ({ state, dispatch }) => cmd({ state, dispatch: (tr) => dispatch(withRenumbering(tr)) });
}

/** Whether `tr` deletes a line break (a whole line or a multi-line selection). */
function removesLineBreak(tr: Transaction): boolean {
  let found = false;
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (!found && toA > fromA && tr.startState.doc.sliceString(fromA, toA).includes('\n'))
      found = true;
  });
  return found;
}

/**
 * Renumbering after edits that need a view and dispatch themselves:
 * CodeMirror's line commands (move, delete) and any user deletion that
 * removes a line break (a selected line deleted with Backspace / Delete,
 * cut, two lines joined). Added to their transaction, one undo step.
 */
export const renumberAfterLineEdits = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  if (!(tr.isUserEvent('move.line') || (tr.isUserEvent('delete') && removesLineBreak(tr))))
    return tr;
  const fix = renumberChanges(tr);
  if (!fix.length) return tr;
  return [
    {
      changes: tr.changes,
      selection: tr.selection,
      effects: tr.effects,
      scrollIntoView: tr.scrollIntoView,
      userEvent: tr.annotation(Transaction.userEvent),
    },
    { changes: fix, sequential: true },
  ];
});

// --- Enter / Backspace ---------------------------------------------------------

/**
 * `Enter` (§5.3): continues the list or quote (bullet with its marker,
 * number + 1 with its delimiter, task as `- [ ] `); on an empty item, ends
 * the list (a nested item moves up one level). CodeMirror's command, without
 * its "make a tight list loose" case.
 */
export const continueList: StateCommand = renumbering(
  insertNewlineContinueMarkupCommand({ nonTightLists: false }),
);

/** `Backspace` right after a bare marker removes it (then its indentation). */
export const deleteListMarkup: StateCommand = renumbering(deleteMarkupBackward);

// --- Nesting -------------------------------------------------------------------

/** Offset of the line's quote prefix end (`> > `), where the list's own indentation starts. */
function quoteEnd(text: string): number {
  return /^(?:[ \t]*>[ \t]?)*/.exec(text)?.[0].length ?? 0;
}

/** The list item whose content holds `pos` (innermost). */
function itemAt(t: Tree, pos: number): SyntaxNode | null {
  for (let n: SyntaxNode | null = t.resolveInner(pos, -1); n; n = n.parent)
    if (n.name === 'ListItem') return n;
  return null;
}

function prevItem(item: SyntaxNode): SyntaxNode | null {
  for (let n = item.prevSibling; n; n = n.prevSibling) if (n.name === 'ListItem') return n;
  return null;
}

function parentItem(item: SyntaxNode): SyntaxNode | null {
  const list = item.parent;
  for (let n = list?.parent ?? null; n; n = n.parent) if (n.name === 'ListItem') return n;
  return null;
}

/** Column (in the line) of the item's content: after the marker and its spaces. */
function contentColumn(state: EditorState, item: SyntaxNode): number {
  const line = state.doc.lineAt(item.from);
  const rest = line.text.slice(item.from - line.from);
  const m = /^(?:[-+*]|\d{1,9}[.)])( {1,4}(?=\S)| *$)?/.exec(rest);
  const marker = m?.[0] ?? '';
  const spaces = m?.[1] ?? '';
  // An empty item's content starts one space after its marker.
  return item.from - line.from + marker.length + (spaces.length ? 0 : 1);
}

/** Lines from the item / selection start to the end of the last item touched. */
function blockLines(
  state: EditorState,
  t: Tree,
  first: SyntaxNode,
  to: number,
): { from: number; to: number } {
  const doc = state.doc;
  let end = Math.max(first.to, to);
  const last = itemAt(t, to);
  if (last) end = Math.max(end, last.to);
  // An item's node can end after trailing blank lines.
  let lastLine = doc.lineAt(end);
  while (lastLine.number > doc.lineAt(first.from).number && !lastLine.text.trim())
    lastLine = doc.line(lastLine.number - 1);
  return { from: doc.lineAt(first.from).number, to: lastLine.number };
}

/**
 * Shifts lines `from`…`to` (numbers) by `delta` columns at the start of
 * their list indentation (after any quote prefix); blank lines untouched.
 */
function shiftLines(
  state: EditorState,
  from: number,
  to: number,
  delta: number,
  done: Set<number>,
): ChangeSpec[] {
  const out: ChangeSpec[] = [];
  for (let n = from; n <= to; n++) {
    const line = state.doc.line(n);
    if (!line.text.trim() || done.has(n)) continue;
    done.add(n);
    const at = line.from + quoteEnd(line.text);
    if (delta > 0) out.push({ from: at, insert: ' '.repeat(delta) });
    else {
      const spaces = /^ */.exec(line.text.slice(at - line.from))?.[0].length ?? 0;
      const remove = Math.min(spaces, -delta);
      if (remove) out.push({ from: at, to: at + remove });
    }
  }
  return out;
}

/**
 * `Tab` in a list item (§5.3): the item (its children with it) becomes a
 * child of the previous item, indented to that item's content (`1. `
 * children by 3); with a selection, every item it touches, by the same
 * amount. `false` when the cursor isn't in an item that can be nested.
 */
export const nestListItem: StateCommand = renumbering(({ state, dispatch }) => {
  if (state.readOnly) return false;
  const t = tree(state);
  const changes: ChangeSpec[] = [];
  const done = new Set<number>();
  for (const r of state.selection.ranges) {
    const startLine = state.doc.lineAt(r.from);
    const item = itemAt(t, r.empty ? r.head : Math.max(r.from, startLine.to));
    if (!item) return false;
    const prev = prevItem(item);
    if (!prev) return false;
    const delta = contentColumn(state, prev) - (item.from - state.doc.lineAt(item.from).from);
    if (delta <= 0) return false;
    const lines = blockLines(state, t, item, r.to);
    changes.push(...shiftLines(state, lines.from, lines.to, delta, done));
    // The first item of a new ordered sublist starts at 1.
    const number = NUMBER.exec(state.sliceDoc(item.from, item.from + 12))?.[2];
    if (number && number !== '1' && !prev.getChild('OrderedList') && !prev.getChild('BulletList'))
      changes.push({ from: item.from, to: item.from + number.length, insert: '1' });
  }
  if (!changes.length) return false;
  dispatch(state.update({ changes: state.changes(changes) }, { userEvent: 'input.indent' }));
  return true;
});

/**
 * `Shift+Tab` in a nested list item (§5.3): the item moves up one level, to
 * its parent item's indentation, its children with it.
 */
export const unnestListItem: StateCommand = renumbering(({ state, dispatch }) => {
  if (state.readOnly) return false;
  const t = tree(state);
  const changes: ChangeSpec[] = [];
  const done = new Set<number>();
  for (const r of state.selection.ranges) {
    const startLine = state.doc.lineAt(r.from);
    const item = itemAt(t, r.empty ? r.head : Math.max(r.from, startLine.to));
    if (!item) return false;
    const parent = parentItem(item);
    if (!parent) return false;
    const col = (n: SyntaxNode): number => n.from - state.doc.lineAt(n.from).from;
    const delta = col(parent) - col(item);
    if (delta >= 0) return false;
    const lines = blockLines(state, t, item, r.to);
    changes.push(...shiftLines(state, lines.from, lines.to, delta, done));
  }
  if (!changes.length) return false;
  dispatch(state.update({ changes: state.changes(changes) }, { userEvent: 'delete.dedent' }));
  return true;
});

/** The cursor (or selection start) is in a list item. */
export function inListItem(state: EditorState): boolean {
  const t = tree(state, state.selection.main.to);
  return state.selection.ranges.every((r) => itemAt(t, r.head) !== null);
}
