/**
 * Folding (EDITOR_SPEC §5.4). The ranges come from the markdown language:
 * heading sections (to the next heading of the same or higher level, its
 * `foldService`), and from the end of the first line to the end of fenced
 * code, list items with children, quotes, tables, HTML blocks and front
 * matter (`foldNodeProp`). Paragraphs don't fold (`markdownFolds`).
 *
 * Fold all folds every range, nested ones included, so unfolding a section
 * shows its subsections folded (VS Code); fold to level `n` folds the
 * sections of headings of level `n` and deeper.
 */
import {
  ensureSyntaxTree,
  foldable,
  foldEffect,
  foldedRanges,
  foldNodeProp,
  syntaxTree,
  unfoldEffect,
} from '@codemirror/language';
import type { EditorState, StateEffect } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { MarkdownConfig } from '@lezer/markdown';

/** Markdown folds pome doesn't want: multi-line paragraphs. */
export const markdownFolds: MarkdownConfig = {
  props: [foldNodeProp.add({ Paragraph: () => null })],
};

/** Time allowed to finish parsing before a fold-all (ms). */
const PARSE_BUDGET = 500;

function isFolded(state: EditorState, from: number, to: number): boolean {
  let found = false;
  foldedRanges(state).between(from, to, (f, t) => {
    if (f === from && t === to) found = true;
  });
  return found;
}

/**
 * `state` with its whole syntax tree: `ensureSyntaxTree` advances the parse,
 * but `syntaxTree(state)` (read by the fold services) keeps the tree the
 * state was created with until a new state is derived from it.
 */
function parsed(state: EditorState): EditorState {
  ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET);
  return state.update({}).state;
}

/** Every foldable range, in document order, nested ones included. */
export function allFoldRanges(full: EditorState): { from: number; to: number }[] {
  const state = parsed(full);
  const out: { from: number; to: number }[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const r = foldable(state, line.from, line.to);
    if (r) out.push(r);
  }
  return out;
}

const HEADING = /^(?:ATX|Setext)Heading(\d)$/;

/** Section ranges of the headings of level `level` and deeper. */
export function headingFoldRanges(
  full: EditorState,
  level: number,
): { from: number; to: number }[] {
  const state = parsed(full);
  const tree = syntaxTree(state);
  const out: { from: number; to: number }[] = [];
  tree.iterate({
    enter(node) {
      const m = HEADING.exec(node.name);
      if (!m) return undefined;
      if (Number(m[1]) >= level) {
        const line = state.doc.lineAt(node.from);
        const r = foldable(state, line.from, line.to);
        if (r) out.push(r);
      }
      return false;
    },
  });
  return out;
}

function foldRanges(view: EditorView, ranges: { from: number; to: number }[]): boolean {
  const effects: StateEffect<unknown>[] = ranges
    .filter((r) => !isFolded(view.state, r.from, r.to))
    .map((r) => foldEffect.of(r));
  if (!effects.length) return false;
  view.dispatch({ effects });
  return true;
}

/** `Mod+Alt+K 0`: every range folds. */
export const foldEverything = (view: EditorView): boolean =>
  foldRanges(view, allFoldRanges(view.state));

/** `Mod+Alt+K J`: every fold opens. */
export function unfoldEverything(view: EditorView): boolean {
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
    effects.push(unfoldEffect.of({ from, to }));
  });
  if (!effects.length) return false;
  view.dispatch({ effects });
  return true;
}

/** `Mod+Alt+K 1…6`: sections of headings of level `level` and deeper fold. */
export const foldToLevel =
  (level: number) =>
  (view: EditorView): boolean =>
    foldRanges(view, headingFoldRanges(view.state, level));
