/**
 * Selection info of the status bar (EDITOR_SPEC §10): characters (code
 * points, a line break counts one) and lines touched, summed over every
 * non-empty selection range. A range ending at a line's start doesn't count
 * that line.
 */
import type { EditorState } from '@codemirror/state';

export interface SelectionInfo {
  chars: number;
  lines: number;
}

/** UTF-16 units minus the second half of each surrogate pair. */
function codePoints(s: string): number {
  let n = s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xdc00 && c <= 0xdfff && i > 0) {
      const p = s.charCodeAt(i - 1);
      if (p >= 0xd800 && p <= 0xdbff) n--;
    }
  }
  return n;
}

/** `null` when every range is empty. */
export function selectionInfo(state: EditorState): SelectionInfo | null {
  let chars = 0;
  let lines = 0;
  const doc = state.doc;
  for (const r of state.selection.ranges) {
    if (r.empty) continue;
    // Chunks never split a surrogate pair (they come from the document's lines).
    for (const iter = doc.iterRange(r.from, r.to); !iter.next().done;)
      chars += codePoints(iter.value);
    const first = doc.lineAt(r.from).number;
    const end = doc.lineAt(r.to);
    lines += end.number - first + (r.to === end.from ? 0 : 1);
  }
  return chars ? { chars, lines } : null;
}

/** `12 chars, 3 lines`. */
export function selectionText(i: SelectionInfo): string {
  const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
  return `${plural(i.chars, 'char')}, ${plural(i.lines, 'line')}`;
}
