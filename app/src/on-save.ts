import type { Text } from '@codemirror/state';
import type { Change } from './text-diff';

/** On-save options (EDITOR_SPEC §4.2); settings in step 08. */
export interface OnSaveOptions {
  /** Default on. */
  ensureFinalNewline: boolean;
  /**
   * Default off: two trailing spaces are a markdown hard line break. When
   * on, a run of 2+ spaces after text is kept, everything else trimmed.
   */
  trimTrailingWhitespace: boolean;
}

export const DEFAULT_ON_SAVE: OnSaveOptions = {
  ensureFinalNewline: true,
  trimTrailingWhitespace: false,
};

/**
 * Edits applied to the buffer just before saving (an undoable transaction,
 * so the editor shows exactly what is on disk).
 */
export function onSaveChanges(doc: Text, o: OnSaveOptions): Change[] {
  const changes: Change[] = [];
  let lastLineEmpty = doc.line(doc.lines).length === 0;
  if (o.trimTrailingWhitespace) {
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      const m = /[ \t]+$/.exec(line.text);
      if (!m) continue;
      const before = line.text.slice(0, m.index);
      if (/^ {2,}$/.test(m[0]) && before.trim() !== '') continue; // hard break
      changes.push({ from: line.from + m.index, to: line.to, insert: '' });
      if (i === doc.lines && before === '') lastLineEmpty = true;
    }
  }
  if (o.ensureFinalNewline && doc.length > 0 && !lastLineEmpty) {
    const last = changes.at(-1);
    if (last && last.to === doc.length) last.insert = '\n';
    else changes.push({ from: doc.length, to: doc.length, insert: '\n' });
  }
  return changes;
}
