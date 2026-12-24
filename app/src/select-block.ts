/**
 * Select All by block (EDITOR_SPEC §5.1): `Mod+A` first selects the block
 * around the selection, then each block around that one, then the document.
 * A Rich grid cell comes before these levels (`cellScope`, RICH_SPEC §6).
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';

interface Span {
  from: number;
  to: number;
}

/** A block: its whole lines (is the selection in it?) and what gets selected. */
interface Level {
  lines: Span;
  range: Span;
}

/** Time to finish the parse where the selection is (ms). */
const PARSE_MS = 100;

/** What is between the fences of a code or math block, after the container's prefix. */
function fencedContent(node: SyntaxNode, text: string): Span | null {
  const parts = node.getChildren(text);
  const first = parts[0];
  const last = parts[parts.length - 1];
  return first && last ? { from: first.from, to: last.to } : null;
}

/** The lines between the front matter's delimiters. */
function frontMatterContent(state: EditorState, node: SyntaxNode): Span | null {
  const open = state.doc.lineAt(node.from).number;
  const close = state.doc.lineAt(node.to).number;
  if (close - open < 2) return null;
  return { from: state.doc.line(open + 1).from, to: state.doc.line(close - 1).to };
}

/** A block without fences: its lines, less a container's marks before it on the first one. */
function wholeBlock(state: EditorState, node: SyntaxNode): Span {
  const first = state.doc.lineAt(node.from);
  let last = state.doc.lineAt(node.to);
  while (last.number > first.number && !last.text.trim()) last = state.doc.line(last.number - 1);
  const indented = !state.sliceDoc(first.from, node.from).trim();
  return { from: indented ? first.from : node.from, to: last.to };
}

function rangeOf(state: EditorState, node: SyntaxNode): Span | null {
  switch (node.name) {
    case 'FencedCode':
      return fencedContent(node, 'CodeText');
    case 'DisplayMath':
      return fencedContent(node, 'DisplayMathText');
    case 'FrontMatter':
      return frontMatterContent(state, node);
    case 'CodeBlock':
    case 'Table':
      return wholeBlock(state, node);
    case 'Blockquote':
      // Quotes in a quote: the outermost one is the level.
      for (let p = node.parent; p; p = p.parent) if (p.name === 'Blockquote') return null;
      return wholeBlock(state, node);
    default:
      return null;
  }
}

/** The blocks around `pos`, innermost first. */
function levelsAt(state: EditorState, tree: Tree, pos: number, side: -1 | 1): Level[] {
  const out: Level[] = [];
  // `resolve`, not `resolveInner`: a fence's own language has no blocks for us.
  for (let n: SyntaxNode | null = tree.resolve(pos, side); n; n = n.parent) {
    const range = rangeOf(state, n);
    // Nothing in it (or blank lines only): no level.
    if (!range || !state.sliceDoc(range.from, range.to).trim()) continue;
    const lines = { from: state.doc.lineAt(n.from).from, to: state.doc.lineAt(n.to).to };
    out.push({ lines, range });
  }
  return out;
}

/** `<details>` tags in raw HTML; comments are matched to be skipped. */
const DETAILS_TAG = /<!--[\s\S]*?-->|<(\/?)details(?=[\s/>])[^>]*>/gi;

/** The quote, list item or document a node is in: a pair of tags stays in one. */
function containerOf(node: SyntaxNode): number {
  let n = node.parent;
  while (n?.parent && n.name !== 'Blockquote' && n.name !== 'ListItem') n = n.parent;
  return n?.parent ? n.from : -1;
}

/**
 * The `<details>` around `pos`, tags included. Markdown has no node for them:
 * blank lines cut the HTML into blocks with markdown between, so the tags are
 * paired here. `cut`: one before `pos` has no end in this tree.
 */
function detailsAt(state: EditorState, tree: Tree, pos: number): { levels: Level[]; cut: boolean } {
  const levels: Level[] = [];
  const open: { from: number; container: number }[] = [];
  const close = (from: number, to: number): void => {
    const first = state.doc.lineAt(from);
    const last = state.doc.lineAt(to);
    const start = state.sliceDoc(first.from, from).trim() ? from : first.from;
    const end = state.sliceDoc(to, last.to).trim() ? to : last.to;
    if (start <= pos && pos <= end)
      levels.push({ lines: { from: start, to: end }, range: { from: start, to } });
  };
  tree.iterate({
    enter(n) {
      if (/^(?:FencedCode|CodeBlock|FrontMatter|DisplayMath)$/.test(n.name)) return false;
      if (n.name !== 'HTMLBlock' && n.name !== 'HTMLTag') return;
      const container = containerOf(n.node);
      for (const m of state.sliceDoc(n.from, n.to).matchAll(DETAILS_TAG)) {
        const at = n.from + m.index;
        if (m[1] === '') open.push({ from: at, container });
        else if (m[1] === '/') {
          const i = open.findLastIndex((o) => o.container === container);
          const start = open[i];
          if (!start) continue;
          close(start.from, at + m[0].length);
          open.length = i;
        }
      }
      return false;
    },
  });
  return { levels, cut: open.some((o) => o.from <= pos) };
}

/** The next level for `Mod+A`, or `null`: the document. */
export function blockScope(state: EditorState): Span | null {
  if (state.selection.ranges.length !== 1) return null;
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.from);
  // Before the line's text or after it: the block is found at the text.
  const start = line.from + (line.text.length - line.text.trimStart().length);
  const end = line.from + line.text.trimEnd().length;
  const pos = start < end ? Math.min(Math.max(sel.from, start), end) : sel.from;

  let cut = false;
  const find = (tree: Tree): Level[] => {
    const before = levelsAt(state, tree, pos, -1);
    const after = levelsAt(state, tree, pos, 1);
    const details = detailsAt(state, tree, pos);
    cut = details.cut;
    const size = ({ range }: Level): number => range.to - range.from;
    return [...(before.length > after.length ? before : after), ...details.levels].sort(
      (a, b) => size(a) - size(b),
    );
  };
  let tree = ensureSyntaxTree(state, line.to, PARSE_MS) ?? syntaxTree(state);
  let levels = find(tree);
  // A block cut by the end of a partial parse: its end isn't known yet.
  if (tree.length < state.doc.length && (cut || levels.some((l) => l.lines.to >= tree.length))) {
    tree = ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? syntaxTree(state);
    levels = find(tree);
  }
  const next = levels.find(
    ({ lines, range }) =>
      sel.from >= lines.from && sel.to <= lines.to && (sel.from > range.from || sel.to < range.to),
  );
  return next ? next.range : null;
}
