/**
 * Editing commands of EDITOR_SPEC §5.1 / §5.2 that CodeMirror doesn't ship
 * (or ships with other rules), written as `StateCommand`s so they are tested
 * on an `EditorState` without a view, plus the table of every editing
 * command bound in the keymap (`editor: true`, built into CodeMirror's keymap
 * by `editor-keys.ts`). Case / sort transforms are lazy (`text-transforms.ts`).
 */
import {
  addCursorAbove,
  addCursorBelow,
  copyLineDown,
  copyLineUp,
  cursorDocEnd,
  cursorDocStart,
  cursorMatchingBracket,
  deleteLine,
  indentLess,
  indentMore,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  redo,
  selectAll,
  simplifySelection,
  toggleComment,
  undo,
  undoSelection,
} from '@codemirror/commands';
import { acceptCompletion } from '@codemirror/autocomplete';
import {
  ensureSyntaxTree,
  foldCode,
  foldedRanges,
  indentUnit,
  syntaxTree,
  unfoldCode,
} from '@codemirror/language';
import {
  ChangeSet,
  CharCategory,
  EditorSelection,
  Facet,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type StateCommand,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { foldEverything, foldToLevel, unfoldEverything } from './folding';
import { nextHeading, previousHeading } from './headings';
import { MD_COMMANDS } from './md-commands';
import { inListItem, nestListItem, unnestListItem } from './md-lists';
import { nextCell, previousCell } from './md-table';

// --- Selection state: expand / shrink stack, whole-word occurrence mode ----

interface SelectionMemo {
  /** Selections before each expand, popped by shrink. */
  stack: readonly EditorSelection[];
  /** `Mod+D` started from an empty cursor: whole word, case-sensitive (§5.1). */
  wholeWord: boolean;
}

const EMPTY_MEMO: SelectionMemo = { stack: [], wholeWord: false };
const setStack = StateEffect.define<readonly EditorSelection[]>();
const setWholeWord = StateEffect.define<boolean>();

/**
 * Reset by any selection or text change that isn't one of these commands
 * (which carry their effects again), so shrink never jumps back to a stale
 * selection.
 */
export const selectionMemo = StateField.define<SelectionMemo>({
  create: () => EMPTY_MEMO,
  update(value, tr) {
    let v = tr.selection || tr.docChanged ? EMPTY_MEMO : value;
    for (const e of tr.effects) {
      if (e.is(setStack)) v = { ...v, stack: e.value };
      else if (e.is(setWholeWord)) v = { ...v, wholeWord: e.value };
    }
    return v;
  },
});

function memo(state: EditorState): SelectionMemo {
  return state.field(selectionMemo, false) ?? EMPTY_MEMO;
}

// --- Occurrences (§5.1) ------------------------------------------------------

/**
 * Start of the next occurrence of `text` at / after `start`, wrapping
 * around, that overlaps none of `taken`; `-1` if none. Case-sensitive;
 * `whole`: not inside a longer word.
 */
export function nextOccurrence(
  state: EditorState,
  text: string,
  whole: boolean,
  start: number,
  taken: readonly SelectionRange[],
): number {
  if (!text) return -1;
  const doc = state.doc.toString();
  const cat = state.charCategorizer(start);
  const isWord = (i: number): boolean =>
    i >= 0 && i < doc.length && cat(doc.charAt(i)) === CharCategory.Word;
  const ok = (i: number): boolean =>
    !(whole && (isWord(i - 1) || isWord(i + text.length))) &&
    !taken.some((r) => r.from < i + text.length && r.to > i);
  for (let i = doc.indexOf(text, start); i >= 0; i = doc.indexOf(text, i + 1)) if (ok(i)) return i;
  for (let i = doc.indexOf(text); i >= 0 && i < start; i = doc.indexOf(text, i + 1))
    if (ok(i)) return i;
  return -1;
}

/** Each empty cursor becomes the word around it (`Mod+D`'s first press). */
function selectWords(state: EditorState, dispatch: (tr: Transaction) => void): boolean {
  const sel = state.selection;
  const next = EditorSelection.create(
    sel.ranges.map((r) => (r.empty ? (state.wordAt(r.head) ?? r) : r)),
    sel.mainIndex,
  );
  if (next.eq(sel)) return false;
  dispatch(state.update({ selection: next, effects: setWholeWord.of(true), userEvent: 'select' }));
  return true;
}

/** The common text of all ranges, or `null` if they differ. */
function sharedText(state: EditorState): string | null {
  const { ranges, main } = state.selection;
  const text = state.sliceDoc(main.from, main.to);
  return ranges.every((r) => state.sliceDoc(r.from, r.to) === text) ? text : null;
}

/**
 * `Mod+D` (§5.1): an empty cursor selects its word; then each press adds the
 * next occurrence (whole word and case-sensitive when started from an empty
 * cursor, plain substring otherwise), which becomes the main selection.
 */
export const addNextOccurrence: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection;
  if (sel.ranges.some((r) => r.empty)) return selectWords(state, dispatch);
  const text = sharedText(state);
  if (text === null) return false;
  const { wholeWord } = memo(state);
  const at = nextOccurrence(state, text, wholeWord, sel.main.to, sel.ranges);
  if (at < 0) return false;
  dispatch(
    state.update({
      selection: sel.addRange(EditorSelection.range(at, at + text.length)),
      effects: [setWholeWord.of(wholeWord), EditorView.scrollIntoView(at)],
      userEvent: 'select',
    }),
  );
  return true;
};

/** `Mod+Alt+K D`: the last added selection moves to the next occurrence. */
export const skipOccurrence: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection;
  if (sel.ranges.some((r) => r.empty)) return selectWords(state, dispatch);
  const text = sharedText(state);
  if (text === null) return false;
  const { wholeWord } = memo(state);
  const others = sel.ranges.filter((_, i) => i !== sel.mainIndex);
  const at = nextOccurrence(state, text, wholeWord, sel.main.to, others);
  if (at < 0 || at === sel.main.from) return false;
  dispatch(
    state.update({
      // The moved range stays the main one (the last added).
      selection: EditorSelection.create(
        [...others, EditorSelection.range(at, at + text.length)],
        others.length,
      ),
      effects: [setWholeWord.of(wholeWord), EditorView.scrollIntoView(at)],
      userEvent: 'select',
    }),
  );
  return true;
};

/**
 * Narrows Select All: the range to select next (a Rich grid cell, RICH_SPEC
 * §6, then the blocks around it, `select-block.ts`), or `null` to leave it to
 * the next scope, then the whole document.
 */
export const selectAllScope =
  Facet.define<(state: EditorState) => { from: number; to: number } | null>();

/** `Mod+A`: the first scope's range that applies (cell, block), else the document. */
export const selectAllScoped: StateCommand = ({ state, dispatch }) => {
  for (const scope of state.facet(selectAllScope)) {
    const r = scope(state);
    if (!r) continue;
    dispatch(state.update({ selection: EditorSelection.range(r.from, r.to), userEvent: 'select' }));
    return true;
  }
  return selectAll({ state, dispatch });
};

/** `Mod+Shift+L`: every occurrence of the selection (or the cursor's word). */
export const selectAllOccurrences: StateCommand = ({ state, dispatch }) => {
  const main = state.selection.main;
  let wholeWord = memo(state).wholeWord;
  let from = main.from;
  let to = main.to;
  if (main.empty) {
    const word = state.wordAt(main.head);
    if (!word) return false;
    ({ from, to } = word);
    wholeWord = true;
  }
  const text = state.sliceDoc(from, to);
  const ranges: SelectionRange[] = [];
  let mainIndex = 0;
  for (
    let at = nextOccurrence(state, text, wholeWord, 0, []);
    at >= 0 && (ranges.length === 0 || at > (ranges.at(-1)?.from ?? 0));
    at = nextOccurrence(state, text, wholeWord, at + text.length, [])
  ) {
    if (at === from) mainIndex = ranges.length;
    ranges.push(EditorSelection.range(at, at + text.length));
    if (ranges.length > 10_000) return false;
  }
  if (!ranges.length) return false;
  dispatch(
    state.update({
      selection: EditorSelection.create(ranges, mainIndex),
      effects: setWholeWord.of(wholeWord),
      userEvent: 'select',
    }),
  );
  return true;
};

/** `Alt+Shift+I` (§5.1): a cursor at the end of each line of each selection. */
export const splitIntoLines: StateCommand = ({ state, dispatch }) => {
  const doc = state.doc;
  const ranges = state.selection.ranges.flatMap((r) => {
    if (r.empty) return [r];
    const first = doc.lineAt(r.from).number;
    let last = doc.lineAt(r.to).number;
    // A selection of whole lines ends at the start of the next one.
    if (last > first && doc.line(last).from === r.to) last--;
    const out: SelectionRange[] = [];
    for (let n = first; n <= last; n++) {
      const line = doc.line(n);
      out.push(EditorSelection.cursor(Math.min(line.to, r.to)));
    }
    return out;
  });
  if (ranges.length === state.selection.ranges.length && ranges.every((r) => r.empty)) {
    if (state.selection.ranges.every((r) => r.empty)) return false;
  }
  dispatch(
    state.update({
      selection: EditorSelection.create(ranges, ranges.length - 1),
      userEvent: 'select',
    }),
  );
  return true;
};

// --- Expand / shrink (§5.1): word → inline span → line → block → section ----

const HEADING = /^(?:ATXHeading|SetextHeading)(\d)$/;

/** Sections (heading to the next heading of the same or a higher level), trimmed. */
function sections(state: EditorState): [number, number][] {
  const tree = ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state);
  const heads: { from: number; level: number }[] = [];
  for (let n = tree.topNode.firstChild; n; n = n.nextSibling) {
    const m = HEADING.exec(n.name);
    if (m) heads.push({ from: n.from, level: Number(m[1]) });
  }
  return heads.map((h, i) => {
    const next = heads.slice(i + 1).find((x) => x.level <= h.level);
    let end = next ? next.from : state.doc.length;
    while (end > h.from && /\s/.test(state.sliceDoc(end - 1, end))) end--;
    return [h.from, end];
  });
}

/** The smallest span strictly containing `r`, or `null`. */
export function expandedRange(state: EditorState, r: SelectionRange): SelectionRange | null {
  const { from, to } = r;
  const spans: [number, number][] = [];
  const word = state.wordAt(r.head);
  if (word) spans.push([word.from, word.to]);
  const tree = ensureSyntaxTree(state, to, 100) ?? syntaxTree(state);
  for (const [pos, side] of [
    [from, 1],
    [to, -1],
  ] as const) {
    for (
      let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side);
      n;
      n = n.parent
    )
      spans.push([n.from, n.to]);
  }
  const doc = state.doc;
  spans.push([doc.lineAt(from).from, doc.lineAt(to).to]);
  spans.push(...sections(state));
  spans.push([0, doc.length]);
  let best: [number, number] | null = null;
  for (const s of spans) {
    const contains = s[0] <= from && s[1] >= to && (s[0] < from || s[1] > to);
    if (contains && (!best || s[1] - s[0] < best[1] - best[0])) best = s;
  }
  return best && EditorSelection.range(best[0], best[1]);
}

export const expandSelection: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection;
  const next = EditorSelection.create(
    sel.ranges.map((r) => expandedRange(state, r) ?? r),
    sel.mainIndex,
  );
  if (next.eq(sel)) return false;
  dispatch(
    state.update({
      selection: next,
      effects: [setStack.of([...memo(state).stack, sel]), setWholeWord.of(memo(state).wholeWord)],
      scrollIntoView: true,
      userEvent: 'select',
    }),
  );
  return true;
};

export const shrinkSelection: StateCommand = ({ state, dispatch }) => {
  const stack = memo(state).stack;
  const previous = stack.at(-1);
  if (!previous) return false;
  dispatch(
    state.update({
      selection: previous,
      effects: [setStack.of(stack.slice(0, -1)), setWholeWord.of(memo(state).wholeWord)],
      scrollIntoView: true,
      userEvent: 'select',
    }),
  );
  return true;
};

// --- Lines and blocks (§5.1) -------------------------------------------------

/**
 * `Mod+L` (§5.1): selects the line(s) of each range, with their line break;
 * a range that already covers whole lines (from a line start to a line start
 * or the document end) grows by the next line (VS Code `expandLineSelection`).
 */
export const selectLine: StateCommand = ({ state, dispatch }) => {
  const { doc } = state;
  const ranges = state.selection.ranges.map((r) => {
    const start = doc.lineAt(r.from);
    let end = doc.lineAt(r.to);
    const toLineStart = !r.empty && end.from === r.to;
    const whole = !r.empty && start.from === r.from && (toLineStart || r.to === doc.length);
    // Whole lines: `end` is the line after them (or the last one at the document end).
    if (!whole && toLineStart) end = doc.lineAt(r.to - 1);
    return EditorSelection.range(start.from, Math.min(end.to + 1, doc.length));
  });
  dispatch(
    state.update({
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
      scrollIntoView: true,
      userEvent: 'select',
    }),
  );
  return true;
};

/** Empty or whitespace only. */
const isBlank = (text: string): boolean => !/\S/.test(text);

/**
 * The block boundary from `pos` (§5.1): the next (`dir` 1) or previous (-1)
 * blank line past the current block, at its start; a run of blank lines is
 * one stop, the document's ends the last ones. A folded range counts as
 * text, so a fold is one block.
 */
export function blockBoundary(state: EditorState, pos: number, dir: 1 | -1): number {
  const { doc } = state;
  const folds: [number, number][] = [];
  foldedRanges(state).between(0, doc.length, (from, to) => {
    folds.push([from, to]);
  });
  // A line starting inside a fold is hidden: part of the fold's block.
  const blank = (n: number): boolean => {
    const line = doc.line(n);
    return isBlank(line.text) && !folds.some(([f, t]) => f < line.from && line.from <= t);
  };
  let n = doc.lineAt(pos).number + dir;
  const inside = (i: number): boolean => i >= 1 && i <= doc.lines;
  if (blank(doc.lineAt(pos).number)) while (inside(n) && blank(n)) n += dir;
  while (inside(n) && !blank(n)) n += dir;
  if (!inside(n)) return dir > 0 ? doc.length : 0;
  return doc.line(n).from;
}

function blockMove(dir: 1 | -1, extend: boolean): StateCommand {
  return ({ state, dispatch }) => {
    const ranges = state.selection.ranges.map((r) => {
      const to = blockBoundary(state, r.head, dir);
      return extend ? EditorSelection.range(r.anchor, to) : EditorSelection.cursor(to);
    });
    dispatch(
      state.update({
        selection: EditorSelection.create(ranges, state.selection.mainIndex),
        scrollIntoView: true,
        userEvent: 'select',
      }),
    );
    return true;
  };
}

/** `Mod+↑/↓` (+`Shift` selects): to the previous / next blank line (§5.1). */
export const blockUp = blockMove(-1, false);
export const blockDown = blockMove(1, false);
export const selectBlockUp = blockMove(-1, true);
export const selectBlockDown = blockMove(1, true);

// --- Lines (§5.2) ------------------------------------------------------------

/** `Mod+Shift+Enter`: a line above each cursor's line, with its indentation. */
export const insertLineAbove: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  dispatch(
    state.update(
      state.changeByRange((r) => {
        const line = state.doc.lineAt(r.from);
        const indent = /^\s*/.exec(line.text)?.[0] ?? '';
        return {
          changes: { from: line.from, insert: indent + state.lineBreak },
          range: EditorSelection.cursor(line.from + indent.length),
        };
      }),
      { scrollIntoView: true, userEvent: 'input' },
    ),
  );
  return true;
};

/**
 * Join lines (§5.2): an empty cursor or a one-line selection joins its line
 * with the next; a multi-line selection joins its lines. The line break and
 * the whitespace around it become one space (none next to an empty line).
 */
export const joinLines: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const doc = state.doc;
  const spec = state.changeByRange((r) => {
    const first = doc.lineAt(r.from);
    let lastNo = doc.lineAt(r.to).number;
    if (lastNo === first.number) lastNo = Math.min(first.number + 1, doc.lines);
    const changes: ChangeSpec[] = [];
    let joint = r.from;
    for (let n = first.number; n < lastNo; n++) {
      const line = doc.line(n);
      const next = doc.line(n + 1);
      const from = line.from + line.text.trimEnd().length;
      const to = next.from + (next.text.length - next.text.trimStart().length);
      const insert = line.text.trim() && next.text.trim() ? ' ' : '';
      if (n === first.number) joint = from;
      changes.push({ from, to, insert });
    }
    const set = ChangeSet.of(changes, doc.length);
    const range = r.empty ? EditorSelection.cursor(set.mapPos(joint, 1)) : r.map(set);
    return { changes, range };
  });
  if (spec.changes.empty) return false;
  dispatch(state.update(spec, { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

/** Indentation inserted by `Tab` at an empty cursor: up to the next indent stop. */
export const insertIndent: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const unit = state.facet(indentUnit);
  dispatch(
    state.update(
      state.changeByRange((r) => {
        const line = state.doc.lineAt(r.from);
        const insert = unit.includes('\t')
          ? '\t'
          : ' '.repeat(unit.length - ((r.from - line.from) % unit.length));
        return {
          changes: { from: r.from, to: r.to, insert },
          range: EditorSelection.cursor(r.from + insert.length),
        };
      }),
      { scrollIntoView: true, userEvent: 'input' },
    ),
  );
  return true;
};

/**
 * `Tab` (§5.2, §5.3), one command deciding by context: in a table → next
 * cell; in list items → nest them; a selection → indent its lines; else
 * indentation at each cursor. (An open completion popup accepts first:
 * `tabKey`.)
 */
export const tab: StateCommand = (target) =>
  nextCell(target) ||
  (inListItem(target.state) && nestListItem(target)) ||
  (target.state.selection.ranges.some((r) => !r.empty) ? indentMore(target) : insertIndent(target));

/** `Shift+Tab`: previous table cell, un-nest list items, or outdent the lines. */
export const shiftTab: StateCommand = (target) =>
  previousCell(target) ||
  (inListItem(target.state) && unnestListItem(target)) ||
  indentLess(target);

/** The `Tab` key: accepts an open completion, else `tab`. */
export const tabKey = (view: EditorView): boolean => acceptCompletion(view) || tab(view);

// --- Wrap selections in `*`, `_`, `~` (§5.2) --------------------------------

/** Characters that wrap a selection but never auto-close (brackets: `closeBrackets`). */
export const WRAP_CHARS = ['*', '_', '~'];

/** The transaction typing `ch` makes when a range is selected, or `null`. */
export function wrapSelections(state: EditorState, ch: string): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.every((r) => r.empty)) return null;
  return state.changeByRange((r) =>
    r.empty
      ? { changes: { from: r.from, insert: ch }, range: EditorSelection.cursor(r.from + 1) }
      : {
          changes: [
            { from: r.from, insert: ch },
            { from: r.to, insert: ch },
          ],
          range: EditorSelection.range(r.anchor + ch.length, r.head + ch.length),
        },
  );
}

/** Typing a wrap character over a selection wraps every selection. */
export const wrapInput = EditorView.inputHandler.of((view, _from, _to, text) => {
  if (!WRAP_CHARS.includes(text) || view.composing) return false;
  const spec = wrapSelections(view.state, text);
  if (!spec) return false;
  view.dispatch(view.state.update(spec, { scrollIntoView: true, userEvent: 'input.type' }));
  return true;
});

// --- The table ----------------------------------------------------------------

export interface EditCommand {
  id: string;
  title: string;
  run: StateCommand | ((view: EditorView) => boolean);
}

/**
 * Every editing command of the keymap (`editor: true`) and the palette:
 * CodeMirror's own where its rules match §5, the ones above otherwise.
 */
export const EDIT_COMMANDS: readonly EditCommand[] = [
  { id: 'edit.undo', title: 'Undo', run: undo },
  { id: 'edit.redo', title: 'Redo', run: redo },
  { id: 'edit.selectAll', title: 'Select All', run: selectAllScoped },
  { id: 'selection.addCursorAbove', title: 'Add Cursor Above', run: addCursorAbove },
  { id: 'selection.addCursorBelow', title: 'Add Cursor Below', run: addCursorBelow },
  {
    id: 'selection.addNextOccurrence',
    title: 'Add Selection to Next Occurrence',
    run: addNextOccurrence,
  },
  {
    id: 'selection.skipOccurrence',
    title: 'Move Last Selection to Next Occurrence',
    run: skipOccurrence,
  },
  {
    id: 'selection.selectAllOccurrences',
    title: 'Select All Occurrences',
    run: selectAllOccurrences,
  },
  { id: 'selection.splitIntoLines', title: 'Add Cursors to Line Ends', run: splitIntoLines },
  { id: 'selection.undoCursor', title: 'Cursor Undo', run: undoSelection },
  { id: 'selection.single', title: 'Back to a Single Cursor', run: simplifySelection },
  { id: 'selection.expand', title: 'Expand Selection', run: expandSelection },
  { id: 'selection.shrink', title: 'Shrink Selection', run: shrinkSelection },
  { id: 'selection.selectLine', title: 'Select Line', run: selectLine },
  { id: 'selection.blockUp', title: 'Go to Previous Blank Line', run: blockUp },
  { id: 'selection.blockDown', title: 'Go to Next Blank Line', run: blockDown },
  {
    id: 'selection.selectBlockUp',
    title: 'Select to Previous Blank Line',
    run: selectBlockUp,
  },
  { id: 'selection.selectBlockDown', title: 'Select to Next Blank Line', run: selectBlockDown },
  { id: 'go.documentStart', title: 'Go to Beginning of Document', run: cursorDocStart },
  { id: 'go.documentEnd', title: 'Go to End of Document', run: cursorDocEnd },
  { id: 'edit.moveLineUp', title: 'Move Line Up', run: moveLineUp },
  { id: 'edit.moveLineDown', title: 'Move Line Down', run: moveLineDown },
  { id: 'edit.duplicateLineUp', title: 'Duplicate Line Up', run: copyLineUp },
  { id: 'edit.duplicateLineDown', title: 'Duplicate Line Down', run: copyLineDown },
  { id: 'edit.deleteLine', title: 'Delete Line', run: deleteLine },
  { id: 'edit.insertLineBelow', title: 'Insert Line Below', run: insertBlankLine },
  { id: 'edit.insertLineAbove', title: 'Insert Line Above', run: insertLineAbove },
  { id: 'edit.joinLines', title: 'Join Lines', run: joinLines },
  { id: 'edit.tab', title: 'Tab: Next Cell / Nest Item / Indent', run: tabKey },
  {
    id: 'edit.shiftTab',
    title: 'Shift+Tab: Previous Cell / Un-nest Item / Outdent',
    run: shiftTab,
  },
  { id: 'edit.indent', title: 'Indent Line', run: indentMore },
  { id: 'edit.outdent', title: 'Outdent Line', run: indentLess },
  { id: 'edit.toggleComment', title: 'Toggle Comment', run: toggleComment },
  { id: 'edit.jumpToBracket', title: 'Go to Matching Bracket', run: cursorMatchingBracket },
  // Navigation (§5.6).
  { id: 'go.nextHeading', title: 'Go to Next Heading', run: nextHeading },
  { id: 'go.previousHeading', title: 'Go to Previous Heading', run: previousHeading },
  // Folding (§5.4).
  { id: 'edit.fold', title: 'Fold', run: foldCode },
  { id: 'edit.unfold', title: 'Unfold', run: unfoldCode },
  { id: 'edit.foldAll', title: 'Fold All', run: foldEverything },
  { id: 'edit.unfoldAll', title: 'Unfold All', run: unfoldEverything },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({
    id: `edit.foldLevel${n}`,
    title: `Fold Headings of Level ${n} and Deeper`,
    run: foldToLevel(n),
  })),
  // Markdown (§5.3).
  ...MD_COMMANDS,
];
