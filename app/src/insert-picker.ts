/**
 * Insert picker list and snippets (EDITOR_SPEC §5.3), loaded on the first
 * trigger (`insert-trigger.ts`). Items are filtered with the palette's fuzzy
 * score; accepting one undoes the typed trigger + filter (one undo step for
 * the whole insertion), then inserts its snippet: block snippets on their
 * own lines with blank lines around, the cursor (or a selected placeholder)
 * on the first field, `Tab` to the next (CodeMirror `snippet()`).
 */
import { type Completion, snippet, startCompletion } from '@codemirror/autocomplete';
import { undo, undoDepth } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { fuzzyMatch } from './fuzzy';
import { endInsertSession, insertSession } from './insert-trigger';
import { formatTable } from './md-table';

// --- Contexts where the trigger is plain text --------------------------------

/** Code, raw HTML, front matter, math (`math-block.ts`), link destinations and URLs. */
const EXCLUDED =
  /^(?:InlineCode|CodeText|CodeBlock|FencedCode|HTMLBlock|HTMLTag|Comment|CommentBlock|ProcessingInstruction|ProcessingInstructionBlock|FrontMatter|URL|Autolink|DisplayMath|InlineMath)$/;

/** Blocks inside which `$…$` / `$$…$$` math is looked for (else the line). */
const MATH_SCOPE = /^(?:Paragraph|ATXHeading\d|SetextHeading\d|TableCell)$/;

/** `pos` lies inside `$…$` or `$$…$$` closed after it (the renderer's math, §5.3). */
function inMath(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  let { from, to } = state.doc.lineAt(pos);
  for (
    let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
    n;
    n = n.parent
  )
    if (MATH_SCOPE.test(n.name)) {
      ({ from, to } = n);
      break;
    }
  if (to - from > 20_000) return false;
  // Dollars inside code spans don't count.
  const chars = state.sliceDoc(from, to).split('');
  tree.iterate({
    from,
    to,
    enter: (n) => {
      if (n.name !== 'InlineCode') return;
      for (let i = Math.max(n.from, from); i < Math.min(n.to, to); i++) chars[i - from] = ' ';
    },
  });
  const text = chars.join('');
  const at = pos - from;
  let open: '$' | '$$' | null = null;
  const re = /\\[\s\S]|\$\$|\$/g;
  for (let m = re.exec(text); m && m.index < at; m = re.exec(text)) {
    const d = m[0];
    if (d.startsWith('\\')) continue;
    if (!open) {
      if (d === '$' && /\s/.test(text.charAt(m.index + 1) || ' ')) continue;
      open = d as '$' | '$$';
    } else if (d === '$$' ? open === '$$' : open === '$') open = null;
    else if (open === '$' && d === '$$') open = null;
  }
  if (!open) return false;
  // Math only if it closes later in the block.
  const rest = text.slice(at);
  return open === '$$' ? rest.includes('$$') : /(?<![\\$])\$(?!\$)/.test(rest);
}

/** The trigger at `from` is plain text there: code, math, HTML, front matter, a URL. */
export function insertExcluded(state: EditorState, from: number): boolean {
  const tree = syntaxTree(state);
  for (
    let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(from, 1);
    n;
    n = n.parent
  )
    if (EXCLUDED.test(n.name)) return true;
  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  // A link destination being typed (not closed yet), a bare URL.
  if (/\]\(<?[^\s()]*$/.test(before)) return true;
  const word = /\S*$/.exec(before)?.[0] ?? '';
  if (/^[<(]?(?:[a-z][\w+.-]*:|www\.)/i.test(word)) return true;
  return inMath(state, from);
}

// --- Items -------------------------------------------------------------------

export interface PickerItem {
  id: string;
  label: string;
  /** Short hint shown after the label. */
  hint: string;
  /** The markdown it inserts, in short (the row's icon). */
  icon: string;
  /**
   * More words that find it (`ol`, `todo`…); one typed in full ranks its
   * item first (Notion's slash names, RICH_SPEC §7: `h1`, `todo`, `callout`…).
   */
  alias?: string;
  /** Starts on its own line, blank lines around. */
  block: boolean;
  /** CodeMirror snippet template (`${field}`); the footnote has none. */
  template?: () => string;
}

/** A `cols` × `rows` (body rows) table, formatted, its first header cell selected. */
function tableTemplate(cols = 3, rows = 2): string {
  const f = formatTable({
    from: 0,
    to: 0,
    prefix: '',
    header: Array.from({ length: cols }, (_, i) => `Column ${i + 1}`),
    aligns: Array.from({ length: cols }, () => 'none' as const),
    body: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')),
  });
  const [a, b] = f.spans[0]?.[0] ?? [0, 0];
  return `${f.text.slice(0, a)}\${${f.text.slice(a, b)}}${f.text.slice(b)}`;
}

const alert = (kind: string, hint: string): PickerItem => ({
  id: `alert-${kind.toLowerCase()}`,
  label: `Alert: ${kind}`,
  hint,
  icon: '[!]',
  alias: `callout admonition${kind === 'Note' ? ' note' : ''}`,
  block: true,
  template: () => `> [!${kind.toUpperCase()}]\n> \${}`,
});

const heading = (n: number): PickerItem => ({
  id: `h${n}`,
  label: `Heading ${n}`,
  hint: '#'.repeat(n),
  icon: '#'.repeat(n),
  alias: `h${n} title`,
  block: true,
  template: () => `${'#'.repeat(n)} \${}`,
});

export const ITEMS: readonly PickerItem[] = [
  {
    id: 'link',
    label: 'Link',
    hint: '[text](url)',
    icon: '[]()',
    alias: 'url href',
    block: false,
    template: () => '[${text}](${url})${}',
  },
  {
    id: 'image',
    label: 'Image',
    hint: '![alt](path)',
    icon: '![]',
    alias: 'picture img',
    block: false,
    template: () => '![${alt text}](${path})${}',
  },
  {
    id: 'table',
    label: 'Table',
    hint: '3 × 2 · or type a size: 5x3',
    icon: '|-|',
    alias: 'grid',
    block: true,
    template: () => tableTemplate(),
  },
  {
    id: 'code',
    label: 'Code Block',
    hint: '```lang',
    icon: '```',
    alias: 'fence snippet',
    block: true,
    template: () => '```${1:}\n${2:}\n```',
  },
  {
    id: 'math',
    label: 'Math Block',
    hint: '$$ … $$',
    icon: '$$',
    alias: 'latex equation formula',
    block: true,
    template: () => '$$\n${}\n$$',
  },
  {
    id: 'mermaid',
    label: 'Mermaid Diagram',
    hint: '```mermaid',
    icon: '◇→',
    alias: 'chart flowchart graph',
    block: true,
    template: () => '```mermaid\n${}\n```',
  },
  {
    id: 'footnote',
    label: 'Footnote',
    hint: '[^n] + definition at the end',
    icon: '[^]',
    alias: 'reference fn',
    block: false,
  },
  {
    id: 'task',
    label: 'Task List',
    hint: '- [ ]',
    icon: '[ ]',
    alias: 'todo checkbox checklist',
    block: true,
    template: () => '- [ ] ${}',
  },
  {
    id: 'bullet',
    label: 'Bullet List',
    hint: '-',
    icon: '-',
    alias: 'ul unordered',
    block: true,
    template: () => '- ${}',
  },
  {
    id: 'numbered',
    label: 'Numbered List',
    hint: '1.',
    icon: '1.',
    alias: 'ol ordered',
    block: true,
    template: () => '1. ${}',
  },
  {
    id: 'quote',
    label: 'Quote',
    hint: '>',
    icon: '>',
    alias: 'blockquote',
    block: true,
    template: () => '> ${}',
  },
  alert('Note', 'useful information'),
  alert('Tip', 'helpful advice'),
  alert('Important', 'key information'),
  alert('Warning', 'needs attention'),
  alert('Caution', 'negative outcomes'),
  heading(1),
  heading(2),
  heading(3),
  {
    id: 'hr',
    label: 'Horizontal Rule',
    hint: '---',
    icon: '---',
    alias: 'divider separator line',
    block: true,
    template: () => '---\n\n${}',
  },
  {
    id: 'details',
    label: 'Details',
    hint: '<details> collapsible',
    icon: '▸',
    alias: 'collapsible summary toggle',
    block: true,
    template: () => '<details>\n<summary>${Summary}</summary>\n\n${}\n\n</details>',
  },
];

const LIST_ITEMS = new Set(['task', 'bullet', 'numbered']);
const LIST_LINE = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
/** An empty quote line / list item's prefix; group 1: what precedes the list marker. */
const EMPTY_ITEM =
  /^([ \t]*(?:>[ \t]?)*[ \t]*)(?:(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/;

export interface PickerCompletion extends Completion {
  insertIcon: string;
  /** Label ranges matched by the filter (`getMatch`). */
  matched: number[];
}

/** Matched character indices → `[from, to, from, to…]` ranges. */
function ranges(positions: readonly number[]): number[] {
  const out: number[] = [];
  for (const p of positions) {
    if (out.length && out[out.length - 1] === p) out[out.length - 1] = p + 1;
    else out.push(p, p + 1);
  }
  return out;
}

/** Table size limits for a typed size (`5x3`). */
export const MAX_COLS = 20;
export const MAX_ROWS = 50;

/**
 * A filter that is a table size, `4x2` (columns × body rows; `x`, `×` or
 * `*`, optionally after `t` … `table`) → that table item, else null.
 */
export function sizedTable(query: string): PickerItem | null {
  const m = /^(?:t|ta|tab|tabl|table)?(\d{1,2})[x×*](\d{1,2})$/i.exec(query);
  if (!m) return null;
  const cols = Number(m[1]);
  const rows = Number(m[2]);
  if (cols < 1 || cols > MAX_COLS || rows < 1 || rows > MAX_ROWS) return null;
  return {
    id: 'table',
    label: `Table ${cols} × ${rows}`,
    hint: `${cols} column${cols > 1 ? 's' : ''} × ${rows} row${rows > 1 ? 's' : ''}`,
    icon: '|-|',
    block: true,
    template: () => tableTemplate(cols, rows),
  };
}

/** The score of an alias typed in full: above any fuzzy match, below a typed table size. */
const EXACT_ALIAS = 1e9;

/** The items matching `query` (fuzzy, palette scoring), best first; list order on ties. */
export function filterItems(query: string): { item: PickerItem; positions: number[] }[] {
  const scored: { item: PickerItem; positions: number[]; score: number; i: number }[] = [];
  const sized = sizedTable(query);
  if (sized) scored.push({ item: sized, positions: [], score: Infinity, i: -1 });
  ITEMS.forEach((item, i) => {
    const m = fuzzyMatch(query, item.label);
    const a = item.alias ? fuzzyMatch(query, item.alias) : null;
    if (!m && !a) return;
    if (query && item.alias?.split(' ').includes(query.toLowerCase())) {
      scored.push({ item, positions: m?.positions ?? [], score: EXACT_ALIAS, i });
      return;
    }
    if (m && (!a || m.score >= a.score - 1))
      scored.push({ item, positions: m.positions, score: m.score, i });
    else if (a) scored.push({ item, positions: [], score: a.score - 1, i });
  });
  scored.sort((x, y) => y.score - x.score || x.i - y.i);
  return scored;
}

export function pickerOptions(query: string): PickerCompletion[] {
  return filterItems(query).map(({ item, positions }) => ({
    label: item.label,
    detail: item.hint,
    type: 'insert',
    insertIcon: item.icon,
    matched: ranges(positions),
    apply: (view: EditorView) => applyItem(view, item),
  }));
}

export const getMatch = (c: Completion): readonly number[] => (c as PickerCompletion).matched ?? [];

/**
 * Where a block snippet goes around `from..to`: its own line, a blank line
 * before / after when the neighbouring text isn't blank (a list item after
 * a list line stays in that list).
 */
function blockPlace(
  state: EditorState,
  from: number,
  to: number,
  item: PickerItem,
): { from: number; to: number; pre: string; post: string } {
  const doc = state.doc;
  const line = doc.lineAt(from);
  let before = state.sliceDoc(line.from, from);
  const endLine = doc.lineAt(to);
  const after = state.sliceDoc(to, endLine.to);
  let pre = '';
  let post = '';
  // An empty list item / quote line turns into the block (Notion's slash
  // menu, RICH_SPEC §7): its prefix is replaced, except the indentation and
  // quote markers before a list marker when the block is a list item.
  const empty = before.trim() && !after.trim() ? EMPTY_ITEM.exec(before) : null;
  if (empty) {
    before = LIST_ITEMS.has(item.id) ? (empty[1] ?? '') : '';
    from = line.from + before.length;
  }
  if (before.trim()) {
    // Text before: a new block after it (a list item in a quote stays there).
    if (!empty) {
      from = line.from + before.trimEnd().length;
      pre = '\n\n';
    }
  } else if (line.number > 1) {
    const prev = doc.line(line.number - 1).text;
    if (prev.trim() && !(LIST_ITEMS.has(item.id) && LIST_LINE.test(prev))) {
      from = line.from;
      pre = '\n';
    }
  }
  if (after.trim()) {
    to += after.length - after.trimStart().length;
    post = '\n\n';
  } else if (endLine.number < doc.lines && doc.line(endLine.number + 1).text.trim()) {
    const next = doc.line(endLine.number + 1).text;
    if (!(LIST_ITEMS.has(item.id) && LIST_LINE.test(next))) post = '\n';
  }
  return { from, to, pre, post };
}

/** `[^n]` at `from..to` (n = the highest numeric id + 1), its definition at the end. */
function footnote(state: EditorState, from: number, to: number): Transaction {
  const doc = state.doc;
  let max = 0;
  for (const m of doc.toString().matchAll(/\[\^(\d{1,9})\]/g)) max = Math.max(max, Number(m[1]));
  const id = `[^${max + 1}]`;
  let last = doc.lines;
  while (last > 1 && !doc.line(last).text.trim()) last--;
  const end = doc.line(last);
  const sep = !end.text.trim() ? '' : /^ {0,3}\[\^[^\]\s]+\]:/.test(end.text) ? '\n' : '\n\n';
  const changes = state.changes([
    { from, to, insert: id },
    { from: end.to, insert: `${sep}${id}: ` },
  ]);
  return state.update({
    changes,
    selection: EditorSelection.cursor(changes.mapPos(end.to, 1)),
    scrollIntoView: true,
    userEvent: 'input.complete',
  });
}

/**
 * The transactions inserting `item` at the open session (else at the
 * cursor): undo the typed trigger, end the session, insert.
 */
export function insertTransactions(state: EditorState, item: PickerItem): Transaction[] {
  const trs: Transaction[] = [];
  let st = state;
  const s = insertSession(st);
  let to = st.selection.main.head;
  let from = s ? s.from : to;
  const push = (tr: Transaction): void => {
    trs.push(tr);
    from = tr.changes.mapPos(from, -1);
    to = tr.changes.mapPos(to, 1);
    st = tr.state;
  };
  if (s?.depth != null)
    while (undoDepth(st) > s.depth) {
      const before = trs.length;
      undo({ state: st, dispatch: push });
      if (trs.length === before) break;
    }
  if (from > to) from = to;
  push(st.update({ effects: endInsertSession.of(null) }));
  if (!item.template) {
    push(footnote(st, from, to));
    return trs;
  }
  let template = item.template();
  if (item.block) {
    const p = blockPlace(st, from, to, item);
    ({ from, to } = p);
    template = p.pre + template + p.post;
  }
  snippet(template)({ state: st, dispatch: push }, { label: item.label }, from, to);
  return trs;
}

/** Accepting a picker row. */
export function applyItem(view: EditorView, item: PickerItem): void {
  view.dispatch(insertTransactions(view.state, item));
  // Code block: the cursor is in the language slot, its completion open.
  if (item.id === 'code') startCompletion(view);
}
