/**
 * The Rich view's decorations (RICH_SPEC §4, §5 line-prefix blocks), built
 * from the editor's Lezer markdown tree for the visible ranges: markers are
 * hidden unless a selection range touches their span (inline) or their line
 * (line prefixes), lines get the classes and indents of their block.
 * Pure: state + ranges in, decorations out (`rich/index.ts` runs it).
 */
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Line, Range, SelectionRange, Text } from '@codemirror/state';
import { Decoration, type WidgetType } from '@codemirror/view';
import { normalizeLabel } from '../link-at';
import {
  AlertTitleWidget,
  BulletWidget,
  FoldWidget,
  TaskWidget,
  TextWidget,
  type AlertKind,
} from './widgets';

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;

/** A list level's indent and a quote level's, in em (`rich.css` uses the same). */
export const LIST_EM = 1.75;
export const QUOTE_EM = 1.25;

export interface RichHooks {
  /** The emoji of a shortcode name; `undefined` while unknown (not drawn). */
  emoji?: (name: string) => string | undefined;
  /** Inline math drawn (`popup`: under its revealed source); `null` = left as source. */
  math?: (tex: string, display: boolean, popup: boolean) => WidgetType | null;
  /** An image (`block`: alone on its line); `null` = left as source. */
  image?: (src: string, alt: string, block: boolean) => WidgetType | null;
  /** The start of the table edited as a grid (`grid.ts`): its cells rendered inline. */
  grid?: number;
  /** A heading line's section: folded, open, or `null` when it can't fold (§9 chevron). */
  folded?: (line: Line) => boolean | null;
  /** Every marker shown, as if each span and line were touched (`rich.revealAll`, §10). */
  revealAll?: boolean;
}

/** Any selection range touches `[from, to]` (inside, or at an edge). */
export function touches(sel: readonly SelectionRange[], from: number, to: number): boolean {
  for (const r of sel) if (r.from <= to && r.to >= from) return true;
  return false;
}

const hide = Decoration.replace({});
const dim = Decoration.mark({ class: 'cm-rich-mark' });
const marginMark = Decoration.mark({ class: 'cm-rich-mark cm-rich-margin' });
const prefixMark = Decoration.mark({ class: 'cm-rich-mark cm-rich-prefix' });
const codeSpan = Decoration.mark({ class: 'cm-rich-code-span' });
const htmlInline = Decoration.mark({ class: 'cm-rich-mark' });
const langLabel = Decoration.mark({ class: 'cm-rich-lang' });
const ruleWidget = Decoration.replace({ widget: new TextWidget('cm-rich-hr', '') });
const breakWidget = Decoration.replace({ widget: new TextWidget('cm-rich-br', '↵') });

const linkMarks = new Map<string, Decoration>();
function linkMark(href: string | null): Decoration {
  const key = href ?? '';
  let d = linkMarks.get(key);
  if (!d) {
    d = Decoration.mark({
      class: 'cm-rich-link',
      attributes: href ? { title: href } : {},
    });
    if (linkMarks.size > 500) linkMarks.clear();
    linkMarks.set(key, d);
  }
  return d;
}

/** What a line of the viewport looks like (one line decoration each). */
interface LineInfo {
  classes: Set<string>;
  /** Nesting: list items and quotes containing the line. */
  lists: number;
  quotes: number;
  /** The line starts a list item (its marker hangs left of the text). */
  item: boolean;
  /** A code line: the indent is a margin (the box starts there). */
  code: boolean;
}

/** The alert of a blockquote's first line (`> [!NOTE]`), if it is one. */
const ALERT = /^[ \t]*(?:>[ \t]?)+\[!(note|tip|important|warning|caution)\][ \t]*$/i;

const SPANS = new Set(['Emphasis', 'StrongEmphasis', 'Strikethrough']);
const SPAN_MARKS = new Set(['EmphasisMark', 'StrikethroughMark']);
/**
 * Blocks drawn from the render (`blocks.ts`) when it saw their source: styled
 * source otherwise (pending, revealed, large file). One class, no inline work.
 */
const SOURCE_BLOCKS: Record<string, string> = {
  Table: 'cm-rich-src',
  DisplayMath: 'cm-rich-src cm-rich-math-src',
  HTMLBlock: 'cm-rich-src cm-rich-html',
  CommentBlock: 'cm-rich-src cm-rich-html',
  ProcessingInstructionBlock: 'cm-rich-src cm-rich-html',
  FrontMatter: 'cm-rich-src cm-rich-meta',
  LinkReference: 'cm-rich-def',
};

function children(node: SyntaxNode, name: string): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === name) out.push(c);
  return out;
}

function child(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === name) return c;
  return null;
}

/** Link definitions of a document (label → URL), per text version. */
const definitionCache = new WeakMap<Text, Map<string, string>>();

function definitions(state: EditorState): Map<string, string> {
  const hit = definitionCache.get(state.doc);
  if (hit) return hit;
  const defs = new Map<string, string>();
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === 'Document' || n.name === 'Blockquote' || /List|ListItem/.test(n.name)) return;
      if (n.name === 'LinkReference') {
        const l = child(n.node, 'LinkLabel');
        const u = child(n.node, 'URL');
        if (l && u) {
          const label = normalizeLabel(state.sliceDoc(l.from, l.to));
          if (!defs.has(label)) defs.set(label, state.sliceDoc(u.from, u.to).replace(/^<|>$/g, ''));
        }
      }
      return false;
    },
  });
  definitionCache.set(state.doc, defs);
  return defs;
}

/** Footnote numbers (label → n) in order of first reference, as the Preview numbers them. */
const footnoteCache = new WeakMap<Text, Map<string, number>>();

function footnoteNumbers(doc: Text): Map<string, number> {
  const hit = footnoteCache.get(doc);
  if (hit) return hit;
  const nums = new Map<string, number>();
  for (const m of doc.toString().matchAll(/\[\^([^\]\s]+)\](?!:)/g)) {
    const label = (m[1] ?? '').toLowerCase();
    if (!nums.has(label)) nums.set(label, nums.size + 1);
  }
  footnoteCache.set(doc, nums);
  return nums;
}

class Builder {
  readonly out: Range<Decoration>[] = [];
  readonly lines = new Map<number, LineInfo>();
  /** Replaced line contents (alert titles, rules): no inline decorations inside. */
  private readonly skip: [number, number][] = [];

  constructor(
    readonly state: EditorState,
    readonly from: number,
    readonly to: number,
    readonly hooks: RichHooks,
  ) {}

  get sel(): readonly SelectionRange[] {
    return this.state.selection.ranges;
  }

  /** The info of the line starting at `lineFrom`, if it is in the range. */
  line(lineFrom: number): LineInfo | null {
    if (lineFrom < this.lineStart(this.from) || lineFrom > this.to) return null;
    let l = this.lines.get(lineFrom);
    if (!l) {
      l = { classes: new Set(), lists: 0, quotes: 0, item: false, code: false };
      this.lines.set(lineFrom, l);
    }
    return l;
  }

  private lineStart(pos: number): number {
    return this.state.doc.lineAt(pos).from;
  }

  /** Each line of `[from, to]` that is in the range. */
  eachLine(from: number, to: number, f: (line: Line) => void): void {
    const doc = this.state.doc;
    if (from > Math.min(to, doc.length)) return;
    const first = doc.lineAt(Math.max(from, this.lineStart(this.from)));
    const last = doc.lineAt(Math.min(to, this.to));
    for (let n = first.number; n <= last.number; n++) f(doc.line(n));
  }

  add(from: number, to: number, deco: Decoration): void {
    if (from > to || (from === to && (deco.spec as { widget?: unknown }).widget === undefined))
      return;
    for (const [a, b] of this.skip) if (from >= a && to <= b) return;
    this.out.push(deco.range(from, to));
  }

  /** Replaces a line's content: nothing else is drawn inside it. */
  replaceLine(from: number, to: number, deco: Decoration): void {
    this.add(from, to, deco);
    this.skip.push([from, to]);
  }

  /** A span's markers are shown: a selection touches it, or `revealAll`. */
  shown(from: number, to: number): boolean {
    return this.hooks.revealAll === true || touches(this.sel, from, to);
  }

  lineTouched(pos: number): boolean {
    const l = this.state.doc.lineAt(pos);
    return this.shown(l.from, l.to);
  }

  /** Line decorations, one per line. */
  finishLines(): void {
    for (const [from, l] of this.lines) {
      const classes = [...l.classes];
      const indent = l.quotes * QUOTE_EM + l.lists * LIST_EM;
      const style: string[] = [];
      if (l.quotes) {
        classes.push('cm-rich-quote');
        style.push(`--rich-quotes: ${l.quotes * QUOTE_EM}em`);
      }
      if (indent) style.push(`${l.code ? 'margin-left' : 'padding-left'}: ${indent}em`);
      if (l.item && !l.code) {
        classes.push('cm-rich-item');
        style.push(`text-indent: -${LIST_EM}em`);
      }
      if (!classes.length && !style.length) continue;
      this.out.push(
        Decoration.line({
          class: classes.join(' '),
          ...(style.length ? { attributes: { style: style.join('; ') } } : {}),
        }).range(from),
      );
    }
  }
}

/** The decorations of the Rich view for the ranges `ranges` (the viewport). */
export function richDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  hooks: RichHooks = {},
): Range<Decoration>[] {
  const out: Range<Decoration>[] = [];
  const tree = syntaxTree(state);
  for (const { from, to } of ranges) {
    const b = new Builder(state, from, to, hooks);
    tree.iterate({ from, to, enter: (n) => enter(b, n.node) });
    blankLines(b);
    b.finishLines();
    out.push(...b.out);
  }
  return out;
}

/**
 * Empty lines between blocks are shorter (the Preview's block margins, §8),
 * except one holding a cursor: the caret takes its line's height, and a
 * short caret reads as a bug (owner check 33).
 */
function blankLines(b: Builder): void {
  b.eachLine(b.from, b.to, (line) => {
    if (line.from !== line.to) return;
    if (b.sel.some((r) => r.empty && r.head === line.from)) return;
    const info = b.line(line.from);
    if (info && !info.code && !info.classes.size) info.classes.add('cm-rich-blank');
  });
}

function enter(b: Builder, node: SyntaxNode): boolean | undefined {
  const name = node.name;
  const { state } = b;
  // The table edited as a grid: `grid.ts` lays out its lines, cells render inline.
  if (name === 'Table' && b.hooks.grid === state.doc.lineAt(node.from).from) return undefined;
  const source = SOURCE_BLOCKS[name];
  if (source !== undefined) {
    b.eachLine(node.from, node.to, (l) => {
      for (const c of source.split(' ')) b.line(l.from)?.classes.add(c);
    });
    return false;
  }
  if (/^ATXHeading[1-6]$/.test(name)) {
    heading(b, node, Number(name.slice(-1)));
    return undefined;
  }
  if (/^SetextHeading[12]$/.test(name)) return setext(b, node, Number(name.slice(-1)));
  switch (name) {
    case 'Blockquote':
      return blockquote(b, node);
    case 'ListItem':
      return listItem(b, node);
    case 'FencedCode':
      fencedCode(b, node);
      return false;
    case 'CodeBlock':
      b.eachLine(node.from, node.to, (l) => {
        const info = b.line(l.from);
        if (info) {
          info.classes.add('cm-rich-code');
          info.code = true;
        }
      });
      codeEdges(b, node.from, node.to);
      return false;
    case 'HorizontalRule': {
      b.line(state.doc.lineAt(node.from).from)?.classes.add('cm-rich-hr-line');
      if (!b.lineTouched(node.from)) b.replaceLine(node.from, node.to, ruleWidget);
      return false;
    }
    case 'Image':
      image(b, node);
      return false;
    case 'InlineMath':
      inlineMath(b, node);
      return false;
    default:
      return inline(b, node);
  }
}

function heading(b: Builder, node: SyntaxNode, level: number): void {
  const { state } = b;
  const line = state.doc.lineAt(node.from);
  b.line(line.from)?.classes.add(`cm-rich-h cm-rich-h${level}`);
  const shown = b.lineTouched(node.from);
  const folded = b.hooks.folded?.(line) ?? null;
  if (folded !== null) {
    const open = child(node, 'HeaderMark');
    const marker =
      shown && open?.from === node.from ? Math.min(open.to + 1, line.to) - open.from : 0;
    b.add(
      line.from,
      line.from,
      Decoration.widget({ widget: new FoldWidget(folded, marker), side: -1 }),
    );
  }
  for (const mark of children(node, 'HeaderMark')) {
    if (mark.from === node.from) {
      // `## ` in the left margin when revealed: the text doesn't move (§5).
      const end = Math.min(mark.to + 1, line.to);
      b.add(mark.from, end, shown ? marginMark : hide);
    } else {
      // Closing `##` (and the spaces before it).
      let start = mark.from;
      while (start > line.from && /[ \t]/.test(state.sliceDoc(start - 1, start))) start--;
      b.add(start, mark.to, shown ? dim : hide);
    }
  }
}

/** A setext underline that is a lone `-` (list item being typed, §5): `- `, quote markers allowed. */
const LONE_DASH = /^[ \t]*-[ \t]*$/;

function setext(b: Builder, node: SyntaxNode, level: number): boolean {
  const { state } = b;
  const mark = child(node, 'HeaderMark');
  const underline = mark ? state.doc.lineAt(mark.from) : null;
  // `text` then `-` with a cursor on the `-` line: a list item in progress, not
  // an h2 (§5, gate note G2). The lines stay a paragraph and a list item line.
  if (
    underline &&
    level === 2 &&
    LONE_DASH.test(underline.text.slice(quotePrefix(underline.text))) &&
    b.sel.some((r) => r.head >= underline.from && r.head <= underline.to)
  ) {
    listInProgress(b, node, underline);
    return true;
  }
  b.eachLine(node.from, node.to, (l) => {
    const info = b.line(l.from);
    if (!info) return;
    if (underline && l.from === underline.from) info.classes.add('cm-rich-setext');
    else info.classes.add(`cm-rich-h cm-rich-h${level}`);
  });
  return true;
}

/** The `-` line of a setext heading drawn as a revealed list item line (§5). */
function listInProgress(b: Builder, node: SyntaxNode, line: Line): void {
  // The text above: the editor's heading highlight (bold) reset.
  b.eachLine(node.from, line.from - 1, (l) => b.line(l.from)?.classes.add('cm-rich-plain'));
  const info = b.line(line.from);
  if (!info) return;
  let level = 1;
  for (let p = node.parent; p; p = p.parent) if (p.name === 'ListItem') level++;
  info.lists = Math.max(info.lists, level);
  info.item = true;
  const start = line.from + quotePrefix(line.text);
  b.add(start, line.to, prefixMark);
}

function blockquote(b: Builder, node: SyntaxNode): boolean {
  const { state } = b;
  const first = state.doc.lineAt(node.from);
  const alert = ALERT.exec(first.text)?.[1]?.toLowerCase() as AlertKind | undefined;
  b.eachLine(node.from, node.to, (l) => {
    const info = b.line(l.from);
    if (!info) return;
    info.quotes++;
    if (alert) info.classes.add(`cm-rich-alert cm-rich-alert-${alert}`);
  });
  // An alert's first line is its title (§5), then the `>` of each line.
  if (alert && !b.lineTouched(first.from)) {
    b.line(first.from)?.classes.add('cm-rich-alert-first');
    b.replaceLine(
      first.from,
      first.to,
      Decoration.replace({ widget: new AlertTitleWidget(alert) }),
    );
  }
  quoteMarks(b, node);
  return true;
}

/** A line's quote markers (`> > `), as a length; 0 when it has none. */
export function quotePrefix(text: string): number {
  return /^[ \t]*(?:>[ \t]?)+/.exec(text)?.[0].length ?? 0;
}

/**
 * `>` markers of the lines of a top-level quote (its lines' prefixes hold
 * every level): hidden, or in the left margin with a cursor on the line.
 */
function quoteMarks(b: Builder, node: SyntaxNode): void {
  for (let p = node.parent; p; p = p.parent) if (p.name === 'Blockquote') return;
  b.eachLine(node.from, node.to, (l) => {
    const n = quotePrefix(l.text);
    if (n) b.add(l.from, l.from + n, b.lineTouched(l.from) ? marginMark : hide);
  });
}

function listItem(b: Builder, node: SyntaxNode): boolean {
  const { state } = b;
  let level = 0;
  for (let p: SyntaxNode | null = node; p; p = p.parent) if (p.name === 'ListItem') level++;
  const ordered = node.parent?.name === 'OrderedList';
  b.eachLine(node.from, node.to, (l) => {
    const info = b.line(l.from);
    if (info) info.lists = Math.max(info.lists, level);
  });
  const mark = child(node, 'ListMark');
  if (!mark) return true;
  const line = state.doc.lineAt(mark.from);
  const info = b.line(line.from);
  if (!info) return true;
  info.item = true;
  // The prefix after any quote markers: indentation, marker, task box, spaces.
  const start = line.from + quotePrefix(line.text);
  const task = child(node, 'Task');
  const box = task ? child(task, 'TaskMarker') : null;
  let textStart = (box ?? mark).to;
  while (textStart < line.to && /[ \t]/.test(state.sliceDoc(textStart, textStart + 1))) textStart++;
  if (b.shown(line.from, textStart)) {
    b.add(start, textStart, prefixMark);
    return true;
  }
  if (box) {
    const checked = /\[[xX]\]/.test(state.sliceDoc(box.from, box.to));
    info.classes.add('cm-rich-task-line');
    b.add(start, textStart, Decoration.replace({ widget: new TaskWidget(checked) }));
  } else if (ordered) {
    // The number as typed (§5): the indentation hidden, the number kept.
    b.add(start, mark.from, hide);
    b.add(mark.from, mark.to, Decoration.mark({ class: 'cm-rich-number' }));
  } else {
    b.add(start, textStart, Decoration.replace({ widget: new BulletWidget(level) }));
  }
  // Continuation lines of the item: their indentation hidden unless touched.
  b.eachLine(line.to + 1, node.to, (l) => {
    const lead = /^[ \t]*/.exec(l.text)?.[0].length ?? 0;
    if (!lead || state.doc.lineAt(l.from).from !== l.from) return;
    if (/^[ \t]*(?:>|[-+*][ \t]|\d+[.)][ \t]|```|~~~)/.test(l.text)) return;
    if (!b.shown(l.from, l.from + lead)) b.add(l.from, l.from + lead, hide);
  });
  return true;
}

function fencedCode(b: Builder, node: SyntaxNode): void {
  const { state } = b;
  const first = state.doc.lineAt(node.from);
  const last = state.doc.lineAt(node.to);
  const marks = children(node, 'CodeMark');
  const closed =
    marks.length > 1 && (marks.at(-1)?.from ?? 0) >= last.from && last.number > first.number;
  b.eachLine(node.from, node.to, (l) => {
    const info = b.line(l.from);
    if (!info) return;
    info.classes.add('cm-rich-code');
    info.code = true;
    const fence = l.from === first.from || (closed && l.from === last.from);
    if (fence) info.classes.add(b.lineTouched(l.from) ? 'cm-rich-fence-src' : 'cm-rich-fence');
  });
  codeEdges(b, node.from, node.to);
  const open = marks[0];
  if (open && !b.lineTouched(open.from)) {
    b.add(open.from, open.to, hide);
    const info = child(node, 'CodeInfo');
    if (info) b.add(info.from, info.to, langLabel);
  }
  const close = closed ? marks.at(-1) : undefined;
  if (close && !b.lineTouched(close.from)) b.add(close.from, close.to, hide);
}

/** The code box's rounded first and last lines. */
function codeEdges(b: Builder, from: number, to: number): void {
  const { doc } = b.state;
  b.line(doc.lineAt(from).from)?.classes.add('cm-rich-code-first');
  b.line(doc.lineAt(to).from)?.classes.add('cm-rich-code-last');
}

function inline(b: Builder, node: SyntaxNode): boolean | undefined {
  const name = node.name;
  const { state, sel } = b;
  if (SPANS.has(name)) {
    const shown = b.shown(node.from, node.to);
    for (let c = node.firstChild; c; c = c.nextSibling)
      if (SPAN_MARKS.has(c.name)) b.add(c.from, c.to, shown ? dim : hide);
    return;
  }
  switch (name) {
    case 'InlineCode': {
      const shown = b.shown(node.from, node.to);
      b.add(node.from, node.to, codeSpan);
      for (const m of children(node, 'CodeMark')) b.add(m.from, m.to, shown ? dim : hide);
      return false;
    }
    case 'Link':
      return link(b, node);
    case 'Autolink': {
      const url = child(node, 'URL');
      if (!url) return false;
      const shown = b.shown(node.from, node.to);
      b.add(url.from, url.to, linkMark(state.sliceDoc(url.from, url.to)));
      for (const m of children(node, 'LinkMark')) b.add(m.from, m.to, shown ? dim : hide);
      return false;
    }
    case 'URL':
      // A bare URL (GFM); the URL of a link / image / definition belongs to it.
      if (!/^(Link|Image|Autolink|LinkReference)$/.test(node.parent?.name ?? ''))
        b.add(node.from, node.to, linkMark(state.sliceDoc(node.from, node.to)));
      return false;
    case 'Emoji': {
      const text = state.sliceDoc(node.from, node.to);
      const emoji = b.hooks.emoji?.(text.slice(1, -1));
      if (emoji && !touches(sel, node.from, node.to))
        b.add(
          node.from,
          node.to,
          Decoration.replace({ widget: new TextWidget('cm-rich-emoji', emoji) }),
        );
      return false;
    }
    case 'Escape':
      if (!b.shown(node.from, node.to)) b.add(node.from, node.from + 1, hide);
      return false;
    case 'HardBreak': {
      const line = state.doc.lineAt(node.from);
      const end = state.sliceDoc(node.from, node.from + 1) === '\\' ? node.from + 1 : line.to;
      if (!b.shown(node.from, end)) b.add(node.from, end, breakWidget);
      return false;
    }
    case 'HTMLTag':
    case 'Comment':
      b.add(node.from, node.to, htmlInline);
      return false;
  }
}

function link(b: Builder, node: SyntaxNode): boolean | undefined {
  const { state, sel } = b;
  const marks = children(node, 'LinkMark');
  const open = marks[0];
  const close = marks[1];
  if (!open || !close) return;
  const url = child(node, 'URL');
  const label = child(node, 'LinkLabel');
  const text = state.sliceDoc(open.to, close.from);
  const shown = b.shown(node.from, node.to);
  // A footnote reference `[^1]`: its number, as a superscript (§4).
  if (!url && !label && text.startsWith('^')) {
    // `[^1]: text` at a line start is the definition (a paragraph for Lezer
    // when its text has spaces): small, dimmed, as other definitions.
    const line = state.doc.lineAt(node.from);
    if (node.from === line.from && state.sliceDoc(node.to, node.to + 1) === ':') {
      b.line(line.from)?.classes.add('cm-rich-def');
      return false;
    }
    const n = footnoteNumbers(state.doc).get(text.slice(1).toLowerCase());
    if (n !== undefined && !touches(sel, node.from, node.to))
      b.add(
        node.from,
        node.to,
        Decoration.replace({ widget: new TextWidget('cm-rich-fn', String(n), 'sup') }),
      );
    return false;
  }
  let href: string | null;
  if (url) href = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
  else {
    const ref = label ? normalizeLabel(state.sliceDoc(label.from, label.to)) : '';
    href = definitions(state).get(ref || normalizeLabel(text)) ?? null;
    // `[text]` with no definition is plain text in the Preview.
    if (href === null && !label) return;
  }
  b.add(open.to, close.from, linkMark(href));
  if (shown) {
    b.add(open.from, open.to, dim);
    b.add(close.from, node.to, dim);
  } else {
    b.add(open.from, open.to, hide);
    b.add(close.from, node.to, hide);
  }
}

/** `$x$`, `$$x$$`, `` $`x`$ ``: MathML, or the source with a live popup under it (§4). */
function inlineMath(b: Builder, node: SyntaxNode): void {
  const marks = children(node, 'InlineMathMark');
  const open = marks[0];
  const close = marks[1];
  if (!open || !close || !b.hooks.math) return;
  const tex = b.state.sliceDoc(open.to, close.from);
  const display = open.to - open.from === 2 && b.state.sliceDoc(open.from, open.to) === '$$';
  if (touches(b.sel, node.from, node.to)) {
    b.add(open.from, open.to, dim);
    b.add(close.from, close.to, dim);
    const w = b.hooks.math(tex, display, true);
    if (w) b.add(node.to, node.to, Decoration.widget({ widget: w, side: 1 }));
    return;
  }
  const w = b.hooks.math(tex, display, false);
  if (w) b.add(node.from, node.to, Decoration.replace({ widget: w }));
}

/** `![alt](src)`: the image; revealed, the source then the image (§4). */
function image(b: Builder, node: SyntaxNode): void {
  const { state } = b;
  if (!b.hooks.image) return;
  const marks = children(node, 'LinkMark');
  const open = marks[0];
  const close = marks[1];
  if (!open || !close) return;
  const alt = state.sliceDoc(open.to, close.from);
  const url = child(node, 'URL');
  let src: string | null;
  if (url) src = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
  else {
    const label = child(node, 'LinkLabel');
    const ref = label ? normalizeLabel(state.sliceDoc(label.from, label.to)) : '';
    src = definitions(state).get(ref || normalizeLabel(alt)) ?? null;
  }
  if (src === null) return;
  const line = state.doc.lineAt(node.from);
  const alone =
    state.sliceDoc(line.from + quotePrefix(line.text), node.from).trim() === '' &&
    state.sliceDoc(node.to, line.to).trim() === '';
  const w = b.hooks.image(src, alt, alone);
  if (!w) return;
  if (touches(b.sel, node.from, node.to))
    b.add(node.to, node.to, Decoration.widget({ widget: w, side: 1 }));
  else b.add(node.from, node.to, Decoration.replace({ widget: w }));
}
