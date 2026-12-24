/** Test helpers: editor states written with selection markers. */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { history } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { selectionMemo } from './edit-commands';

/**
 * `state` with its whole syntax tree. A new state parses for 20 ms at most, so
 * a busy machine leaves it a partial tree; `ensureSyntaxTree` finishes the
 * parse, but only a state derived after it shows the result.
 */
export function parsed(state: EditorState): EditorState {
  if (!ensureSyntaxTree(state, state.doc.length, 5000)) throw new Error('parse not finished');
  return state.update({}).state;
}

/**
 * A state from text with markers: `¦` a cursor, `«…»` a selection (anchor
 * at `«`), `»…«` a backward one.
 */
export function st(marked: string, extra: TransactionSpec[] = []): EditorState {
  const ranges: ReturnType<typeof EditorSelection.range>[] = [];
  let text = '';
  let open: { at: number; ch: string } | null = null;
  for (const c of marked) {
    if (c === '¦') ranges.push(EditorSelection.cursor(text.length));
    else if ((c === '«' || c === '»') && !open) open = { at: text.length, ch: c };
    else if (c === '«' || c === '»') {
      const o = open as { at: number; ch: string };
      ranges.push(
        o.ch === '«'
          ? EditorSelection.range(o.at, text.length)
          : EditorSelection.range(text.length, o.at),
      );
      open = null;
    } else text += c;
  }
  let state = EditorState.create({
    doc: text,
    selection: EditorSelection.create(ranges.length ? ranges : [EditorSelection.cursor(0)]),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      selectionMemo,
      markdown({ base: markdownLanguage }),
      history(),
    ],
  });
  for (const spec of extra) state = state.update(spec).state;
  return parsed(state);
}

/** The text with the selection markers back in. */
export function show(state: EditorState): string {
  const doc = state.doc.toString();
  const marks: [number, string][] = [];
  for (const r of state.selection.ranges) {
    if (r.empty) marks.push([r.head, '¦']);
    else if (r.anchor < r.head) marks.push([r.anchor, '«'], [r.head, '»']);
    else marks.push([r.head, '»'], [r.anchor, '«']);
  }
  marks.sort((a, b) => b[0] - a[0]);
  let out = doc;
  for (const [at, m] of marks) out = out.slice(0, at) + m + out.slice(at);
  return out;
}
