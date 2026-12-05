/**
 * Text commands (EDITOR_SPEC §5.2) of the palette, upper / lower case also on
 * chords; loaded on first use: case transforms on every selection (an empty cursor takes its word), and line
 * transforms (sort, reverse, unique) on the lines of every selection, or the
 * whole document when nothing is selected (as VS Code).
 */
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type StateCommand,
} from '@codemirror/state';

function caseCommand(f: (text: string) => string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const spec = state.changeByRange((r) => {
      const span = r.empty ? (state.wordAt(r.head) ?? r) : r;
      const text = state.sliceDoc(span.from, span.to);
      const insert = f(text);
      // Same length for these transforms in practice; mapped otherwise.
      const range =
        insert.length === text.length
          ? r
          : EditorSelection.range(span.from, span.from + insert.length);
      return { changes: { from: span.from, to: span.to, insert }, range };
    });
    if (spec.changes.empty) return false;
    dispatch(state.update(spec, { userEvent: 'input' }));
    return true;
  };
}

export const titleCase = (text: string): string =>
  text
    .toLocaleLowerCase()
    .replace(
      /(^|[^\p{L}\p{N}'’])(\p{L})/gu,
      (_, before: string, c: string) => before + c.toLocaleUpperCase(),
    );

export const upperCase = caseCommand((t) => t.toLocaleUpperCase());
export const lowerCase = caseCommand((t) => t.toLocaleLowerCase());
export const toTitleCase = caseCommand(titleCase);

interface Block {
  /** First and last line numbers. */
  first: number;
  last: number;
}

/** The line blocks the selections cover (merged), or the whole document if all are empty. */
function lineBlocks(state: EditorState): Block[] {
  const doc = state.doc;
  if (state.selection.ranges.every((r) => r.empty)) return [{ first: 1, last: doc.lines }];
  const blocks: Block[] = [];
  for (const r of state.selection.ranges) {
    if (r.empty) continue;
    const first = doc.lineAt(r.from).number;
    let last = doc.lineAt(r.to).number;
    if (last > first && doc.line(last).from === r.to) last--;
    const prev = blocks.at(-1);
    if (prev && first <= prev.last + 1) prev.last = Math.max(prev.last, last);
    else blocks.push({ first, last });
  }
  return blocks;
}

function linesCommand(f: (lines: string[]) => string[]): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const doc = state.doc;
    const changes: ChangeSpec[] = [];
    /** Each block's span after the change, for the new selection. */
    const spans: { from: number; to: number; oldFrom: number; oldTo: number }[] = [];
    let shift = 0;
    let changed = false;
    for (const b of lineBlocks(state)) {
      const from = doc.line(b.first).from;
      const to = doc.line(b.last).to;
      const lines = doc.sliceString(from, to).split('\n');
      const insert = f(lines).join(state.lineBreak);
      changed ||= insert !== lines.join('\n');
      changes.push({ from, to, insert });
      spans.push({
        from: from + shift,
        to: from + shift + insert.length,
        oldFrom: from,
        oldTo: to,
      });
      shift += insert.length - (to - from);
    }
    const map = (r: SelectionRange): SelectionRange => {
      const s = spans.find((x) => r.from >= x.oldFrom && r.to <= x.oldTo + 1);
      if (!s) return r;
      if (r.empty) return EditorSelection.cursor(Math.min(r.head, s.to));
      return r.anchor <= r.head
        ? EditorSelection.range(s.from, s.to)
        : EditorSelection.range(s.to, s.from);
    };
    if (!changed) return false;
    dispatch(
      state.update({
        changes,
        selection: EditorSelection.create(
          state.selection.ranges.map(map),
          state.selection.mainIndex,
        ),
        userEvent: 'input',
      }),
    );
    return true;
  };
}

const sensitive = new Intl.Collator(undefined, { numeric: true });
const insensitive = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });

export const sortAscending = linesCommand((l) => [...l].sort(sensitive.compare));
export const sortDescending = linesCommand((l) => [...l].sort(sensitive.compare).reverse());
export const sortCaseInsensitive = linesCommand((l) => [...l].sort(insensitive.compare));
export const reverseLines = linesCommand((l) => [...l].reverse());
export const uniqueLines = linesCommand((l) => [...new Set(l)]);

/** id → command; titles live with the registration (`main.ts`). */
export const TRANSFORMS: Record<string, StateCommand> = {
  'edit.upperCase': upperCase,
  'edit.lowerCase': lowerCase,
  'edit.titleCase': toTitleCase,
  'edit.sortAscending': sortAscending,
  'edit.sortDescending': sortDescending,
  'edit.sortCaseInsensitive': sortCaseInsensitive,
  'edit.reverseLines': reverseLines,
  'edit.uniqueLines': uniqueLines,
};
