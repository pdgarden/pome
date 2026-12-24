/**
 * The document's headings from the editor's syntax tree (EDITOR_SPEC §5.6):
 * go to heading, next / previous heading. Always current (no render needed,
 * works in Editor view); a leading front matter block is skipped as the
 * renderer does (`front_matter.rs`). Heading ids (slugs) are never computed
 * here: they come from the renderer (`document_headings`).
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type EditorState,
  type StateCommand,
  type StateEffect,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { Tree } from '@lezer/common';
import { recordStop } from './nav-history';

export interface SourceHeading {
  level: number;
  /** Plain text: markup characters, link targets and titles left out. */
  text: string;
  /** 1-based line of the heading's first line. */
  line: number;
  /** Offset of its start. */
  from: number;
}

const HEADING = /^(?:ATXHeading|SetextHeading)(\d)$/;
/** Syntax left out of a heading's text. */
const MARKUP = new Set([
  'HeaderMark',
  'EmphasisMark',
  'CodeMark',
  'LinkMark',
  'StrikethroughMark',
  'URL',
  'LinkTitle',
  'LinkLabel',
]);

/** End offset of a leading YAML (`---` … `---` / `...`) or TOML (`+++`) block, else 0. */
export function frontMatterEnd(state: EditorState): number {
  const doc = state.doc;
  const first = doc
    .line(1)
    .text.replace(/^\uFEFF/, '')
    .trimEnd();
  if (first !== '---' && first !== '+++') return 0;
  for (let n = 2; n <= doc.lines; n++) {
    const t = doc.line(n).text.trimEnd();
    if (first === '+++' ? t === '+++' : t === '---' || t === '...') return doc.line(n).to;
  }
  return 0;
}

/** Every heading, in document order (inside quotes and lists too); may parse for `timeoutMs`. */
export function sourceHeadings(state: EditorState, timeoutMs = 200): SourceHeading[] {
  return headingsIn(
    state,
    ensureSyntaxTree(state, state.doc.length, timeoutMs) ?? syntaxTree(state),
  );
}

/** The headings of `tree`, a syntax tree of `state`'s text (maybe partial). */
export function headingsIn(state: EditorState, tree: Tree): SourceHeading[] {
  const skip = frontMatterEnd(state);
  const out: SourceHeading[] = [];
  tree.iterate({
    from: skip,
    enter(n) {
      const m = HEADING.exec(n.name);
      if (!m) return;
      if (n.from < skip) return false;
      let text = '';
      let at = n.from;
      n.node.toTree().iterate({
        enter(c) {
          if (!MARKUP.has(c.name)) return;
          text += state.sliceDoc(at, n.from + c.from);
          at = n.from + c.to;
          return false;
        },
      });
      text += state.sliceDoc(at, n.to);
      out.push({
        level: Number(m[1]),
        text: text.replace(/\s+/g, ' ').trim(),
        line: state.doc.lineAt(n.from).number,
        from: n.from,
      });
      return false;
    },
  });
  return out;
}

/** The heading after (`1`) / before (`-1`) line `line`, no wrap. */
export function adjacentHeading(
  headings: readonly SourceHeading[],
  line: number,
  dir: 1 | -1,
): SourceHeading | null {
  if (dir === 1) return headings.find((h) => h.line > line) ?? null;
  return headings.findLast((h) => h.line < line) ?? null;
}

/** A jump to `pos`: cursor there, scrolled near the top, a history stop left behind. */
export function jumpTo(
  state: EditorState,
  pos: number,
  y: 'start' | 'center' = 'start',
): TransactionSpec & { effects: StateEffect<unknown>[] } {
  return {
    selection: EditorSelection.cursor(pos),
    effects: [
      recordStop.of(state.selection.main.head),
      EditorView.scrollIntoView(pos, y === 'start' ? { y: 'start', yMargin: 48 } : { y: 'center' }),
    ],
    userEvent: 'select',
  };
}

function headingStep(dir: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    const line = state.doc.lineAt(state.selection.main.head).number;
    const h = adjacentHeading(sourceHeadings(state), line, dir);
    if (!h) return false;
    dispatch(state.update(jumpTo(state, h.from)));
    return true;
  };
}

/** `Ctrl+Alt+↓/↑` (macOS), `Alt+PageDown/PageUp` (§5.6). */
export const nextHeading = headingStep(1);
export const previousHeading = headingStep(-1);
