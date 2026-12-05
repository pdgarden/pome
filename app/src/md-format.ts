/**
 * Formatting commands of EDITOR_SPEC §5.3: inline toggles (bold, italic,
 * code, strikethrough), link, heading level, task checkbox, blockquote /
 * bullet / numbered list on lines. Every command works on all selections
 * (§5.1); `StateCommand`s, tested on an `EditorState`.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type StateCommand,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { renumbering } from './md-lists';

function tree(state: EditorState, upTo = state.doc.length): Tree {
  return ensureSyntaxTree(state, upTo, 100) ?? syntaxTree(state);
}

// --- Inline toggles ----------------------------------------------------------

export type InlineKind = 'bold' | 'italic' | 'code' | 'strike';

const INLINE: Record<InlineKind, { node: string; mark: string }> = {
  bold: { node: 'StrongEmphasis', mark: '**' },
  italic: { node: 'Emphasis', mark: '_' },
  code: { node: 'InlineCode', mark: '`' },
  strike: { node: 'Strikethrough', mark: '~~' },
};

/** The node of `name` holding the whole range (markers included), innermost. */
function enclosing(t: Tree, r: SelectionRange, name: string): SyntaxNode | null {
  for (const [pos, side] of [
    [r.from, 1],
    [r.from, -1],
    [r.to, -1],
  ] as const) {
    for (let n: SyntaxNode | null = t.resolveInner(pos, side); n; n = n.parent)
      if (n.name === name && n.from <= r.from && n.to >= r.to) return n;
  }
  return null;
}

const isWordChar = (ch: string): boolean => /[\p{L}\p{N}_]/u.test(ch);

/**
 * Toggles `kind` on every selection (§5.3): off when the range is inside
 * (or is) such a span (`*` / `__` variants included), on otherwise; an
 * empty cursor applies to its word, or inserts an empty pair around itself.
 */
export function toggleInline(kind: InlineKind): StateCommand {
  const { node, mark } = INLINE[kind];
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const t = tree(state, state.selection.main.to + 200);
    const spec = state.changeByRange((r) => {
      const n = enclosing(t, r, node);
      if (n) {
        // Toggle off: the first and last mark children.
        const open = n.firstChild;
        const close = n.lastChild;
        if (open && close && open !== close) {
          const changes = [
            { from: open.from, to: open.to },
            { from: close.from, to: close.to },
          ];
          const set = state.changes(changes);
          return { changes, range: r.map(set, 1) };
        }
      }
      if (r.empty) {
        const before = state.sliceDoc(r.from - mark.length, r.from);
        const after = state.sliceDoc(r.from, r.from + mark.length);
        // An empty pair around the cursor (`**¦**`): removed.
        if (before === mark && after === mark)
          return {
            changes: { from: r.from - mark.length, to: r.from + mark.length },
            range: EditorSelection.cursor(r.from - mark.length),
          };
      }
      const word = r.empty ? state.wordAt(r.head) : null;
      const from = word ? word.from : r.from;
      const to = word ? word.to : r.to;
      const text = state.sliceDoc(from, to);
      let m = mark;
      // `_` inside a word isn't emphasis (CommonMark): `*` there.
      if (
        kind === 'italic' &&
        (isWordChar(state.sliceDoc(from - 1, from)) || isWordChar(state.sliceDoc(to, to + 1)))
      )
        m = '*';
      let open = m;
      let close = m;
      if (kind === 'code' && text.includes('`')) {
        const longest = Math.max(...(text.match(/`+/g) ?? ['']).map((s) => s.length));
        open = `${'`'.repeat(longest + 1)} `;
        close = ` ${'`'.repeat(longest + 1)}`;
      }
      const changes = [
        { from, insert: open },
        { from: to, insert: close },
      ];
      const range =
        r.empty && !word
          ? EditorSelection.cursor(r.from + open.length)
          : EditorSelection.range(r.anchor + open.length, r.head + open.length);
      return { changes, range };
    });
    dispatch(state.update(spec, { scrollIntoView: true, userEvent: 'input.format' }));
    return true;
  };
}

// --- Link --------------------------------------------------------------------

/** `http(s)://…` / `mailto:…` on one line, no spaces (smart paste, `Mod+K`). */
export function isUrl(text: string): boolean {
  return /^(?:https?:\/\/[^\s<>]+|mailto:[^\s<>]+)$/i.test(text.trim());
}

/**
 * `Mod+K` (§5.3) on every selection: `[sel](…)` with the cursor in the URL;
 * with `url` (a URL in the clipboard), `[sel](url)` with the cursor after
 * it. An empty cursor uses its word, or leaves the cursor in `[]`.
 */
export function insertLink(state: EditorState, url: string | null): TransactionSpec {
  return state.changeByRange((r) => {
    const word = r.empty ? state.wordAt(r.head) : null;
    const from = word ? word.from : r.from;
    const to = word ? word.to : r.to;
    const target = url ?? '';
    const changes = [
      { from, insert: '[' },
      { from: to, insert: `](${target})` },
    ];
    const end = to + 2 + 2 + target.length;
    let range: SelectionRange;
    if (from === to) range = EditorSelection.cursor(from + 1);
    else if (url) range = EditorSelection.cursor(end);
    else range = EditorSelection.cursor(to + 3);
    return { changes, range };
  });
}

// --- Lines -------------------------------------------------------------------

/** Line numbers touched by the selections, each once, in order. */
function selectedLines(state: EditorState): number[] {
  const out = new Set<number>();
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    let last = state.doc.lineAt(r.to).number;
    // A selection of whole lines ends at the start of the next one.
    if (last > first && state.doc.line(last).from === r.to) last--;
    for (let n = first; n <= last; n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** A line split in its block prefixes. */
interface LineParts {
  /** `> > ` quote markers. */
  quote: string;
  /** Spaces before the list marker or the text. */
  indent: string;
  /** `- `, `1. ` (with its spaces), or `''`. */
  marker: string;
  /** `[ ] ` / `[x] `, or `''`. */
  task: string;
  rest: string;
}

const LIST = /^([-+*]|\d{1,9}[.)])( +|$)/;

function parts(text: string): LineParts {
  const quote = /^(?:[ \t]*>[ \t]?)*/.exec(text)?.[0] ?? '';
  let rest = text.slice(quote.length);
  const indent = /^[ \t]*/.exec(rest)?.[0] ?? '';
  rest = rest.slice(indent.length);
  // `---` / `***` are rules, not list items.
  const m = /^([-*_])(?: *\1){2,} *$/.test(rest) ? null : LIST.exec(rest);
  const marker = m?.[0] ?? '';
  rest = rest.slice(marker.length);
  const task = marker ? (/^\[[ xX]\](?: +|$)/.exec(rest)?.[0] ?? '') : '';
  rest = rest.slice(task.length);
  return { quote, indent, marker, task, rest };
}

function inCode(t: Tree, pos: number): boolean {
  for (let n: SyntaxNode | null = t.resolveInner(pos, 1); n; n = n.parent)
    if (/^(?:FencedCode|CodeBlock|HTMLBlock|CommentBlock)$/.test(n.name)) return true;
  return false;
}

/** Applies line changes, keeping each cursor on its text. */
function dispatchLines(
  state: EditorState,
  dispatch: (tr: ReturnType<EditorState['update']>) => void,
  changes: ChangeSpec[],
  userEvent: string,
): boolean {
  if (!changes.length) return false;
  const set = state.changes(changes);
  dispatch(
    state.update({
      changes: set,
      selection: EditorSelection.create(
        state.selection.ranges.map((r) => {
          // A selection starting at a line start keeps the line's new prefix.
          const keep = (pos: number): number =>
            set.mapPos(
              pos,
              !r.empty && pos === r.from && state.doc.lineAt(pos).from === pos ? -1 : 1,
            );
          return EditorSelection.range(keep(r.anchor), keep(r.head));
        }),
        state.selection.mainIndex,
      ),
      scrollIntoView: true,
      userEvent,
    }),
  );
  return true;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;

/** Changes that make line `n` a heading of `level` (0 = paragraph); setext converted to ATX. */
function headingChanges(
  state: EditorState,
  t: Tree,
  n: number,
  level: (current: number) => number,
): ChangeSpec[] {
  const line = state.doc.line(n);
  if (!line.text.trim() || inCode(t, line.from)) return [];
  // A setext heading: its text lines, then the `===` / `---` underline.
  let setext: SyntaxNode | null = null;
  for (let x: SyntaxNode | null = t.resolveInner(line.from, 1); x; x = x.parent)
    if (/^SetextHeading\d$/.test(x.name)) setext = x;
  if (setext) {
    const first = state.doc.lineAt(setext.from);
    const under = state.doc.lineAt(setext.to);
    if (n !== first.number) return [];
    const current = Number(setext.name.slice(-1));
    const want = Math.max(0, Math.min(6, level(current)));
    if (want === current) return [];
    const out: ChangeSpec[] = [{ from: state.doc.line(under.number - 1).to, to: under.to }];
    if (want) out.push({ from: first.from, insert: `${'#'.repeat(want)} ` });
    return out;
  }
  const p = parts(line.text);
  // Only the line's text: a heading inside a quote or list item keeps its prefix.
  const at = line.from + p.quote.length + p.indent.length + p.marker.length;
  const rest = line.text.slice(at - line.from);
  const m = ATX.exec(rest);
  const current = m?.[1]?.length ?? 0;
  const want = Math.max(0, Math.min(6, level(current)));
  if (want === current) return [];
  const insert = want ? `${'#'.repeat(want)} ` : '';
  return [{ from: at, to: at + (m?.[0].length ?? 0), insert }];
}

/** `Cmd+Alt+0…6` / `Ctrl+Shift+0…6` (§5.3): level of every selected line (0 = paragraph). */
export function setHeading(level: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const t = tree(state);
    const changes = selectedLines(state).flatMap((n) => headingChanges(state, t, n, () => level));
    // Nothing to change is still handled (the key is consumed).
    if (!changes.length) return true;
    return dispatchLines(state, dispatch, changes, 'input.format');
  };
}

/** Heading level up (one more `#`) / down (one less, 1 → paragraph). */
export function stepHeading(delta: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const t = tree(state);
    const changes = selectedLines(state).flatMap((n) =>
      headingChanges(state, t, n, (c) => c + delta),
    );
    if (!changes.length) return true;
    return dispatchLines(state, dispatch, changes, 'input.format');
  };
}

/**
 * Task checkbox on every selected line (§5.3): `[ ]` ↔ `[x]`; a list item
 * without one gets `[ ] `, another line becomes `- [ ] …`.
 */
export const toggleTask: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const t = tree(state);
  const changes: ChangeSpec[] = [];
  for (const n of selectedLines(state)) {
    const line = state.doc.line(n);
    if (!line.text.trim() || inCode(t, line.from)) continue;
    const p = parts(line.text);
    const at = line.from + p.quote.length + p.indent.length + p.marker.length;
    if (p.task) {
      const checked = /^\[[xX]\]/.test(p.task);
      changes.push({ from: at + 1, to: at + 2, insert: checked ? ' ' : 'x' });
    } else if (p.marker) {
      // `-` alone on its line: a space first.
      changes.push({ from: at, insert: p.marker.endsWith(' ') ? '[ ] ' : ' [ ] ' });
    } else {
      changes.push({ from: at, insert: '- [ ] ' });
    }
  }
  return dispatchLines(state, dispatch, changes, 'input.format');
};

/** Palette: blockquote on the selected lines (toggle). */
export const toggleBlockquote: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state).map((n) => state.doc.line(n));
  const quoted = lines.filter((l) => l.text.trim()).every((l) => /^ {0,3}>/.test(l.text));
  const changes: ChangeSpec[] = lines.flatMap((l): ChangeSpec[] => {
    if (quoted) {
      const m = /^ {0,3}> ?/.exec(l.text);
      return m ? [{ from: l.from, to: l.from + m[0].length }] : [];
    }
    return [{ from: l.from, insert: l.text.trim() ? '> ' : '>' }];
  });
  return dispatchLines(state, dispatch, changes, 'input.format');
};

/** Palette: bullet (`- `) or numbered (`1. `, `2. `…) list on the selected lines (toggle). */
export function toggleList(kind: 'bullet' | 'ordered'): StateCommand {
  const command: StateCommand = ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = selectedLines(state)
      .map((n) => state.doc.line(n))
      .filter((l) => l.text.trim());
    const isKind = (m: string): boolean => (kind === 'bullet' ? /^[-+*]/ : /^\d/).test(m);
    const all = lines.every((l) => {
      const m = parts(l.text).marker;
      return m && isKind(m);
    });
    const changes: ChangeSpec[] = [];
    let i = 0;
    for (const l of lines) {
      const p = parts(l.text);
      const at = l.from + p.quote.length + p.indent.length;
      const end = at + p.marker.length;
      if (all) changes.push({ from: at, to: end });
      else {
        i++;
        const marker = kind === 'bullet' ? '- ' : `${i}. `;
        if (!p.marker || !isKind(p.marker)) changes.push({ from: at, to: end, insert: marker });
      }
    }
    return dispatchLines(state, dispatch, changes, 'input.format');
  };
  return kind === 'ordered' ? renumbering(command) : command;
}
