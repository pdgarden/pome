import { codeFolding, foldedRanges } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { captureEditor, restoreSpec, sanitize } from './file-state';

const text = 'one\ntwo\nthree\nfour\n';

function state(): EditorState {
  return EditorState.create({
    doc: text,
    extensions: [codeFolding(), EditorState.allowMultipleSelections.of(true)],
  });
}

function folds(s: EditorState): [number, number][] {
  const out: [number, number][] = [];
  foldedRanges(s).between(0, s.doc.length, (from, to) => {
    out.push([from, to]);
  });
  return out;
}

describe('file state', () => {
  it('sanitizes what comes from disk', () => {
    expect(sanitize(null)).toEqual({});
    expect(
      sanitize({
        view: 'nope',
        selections: [
          { anchor: 1, head: 'x' },
          { anchor: 2, head: 3 },
        ],
        folds: [[4, 2], [1, 3], 'x'],
        scrollLine: 7,
        previewLine: 2.5,
      }),
    ).toEqual({
      selections: [{ anchor: 2, head: 3 }],
      folds: [[1, 3]],
      scrollLine: 7,
      previewLine: 2.5,
    });
    expect(sanitize({ view: 'preview' }).view).toBe('preview');
    expect(sanitize({ view: 'editor', zen: true })).toEqual({ view: 'editor', zen: true });
    expect(sanitize({ zen: false }).zen).toBeUndefined();
    expect(sanitize({ zen: 'nope' }).zen).toBeUndefined();
    // Zen was a view before gate G1: the view it came from becomes `true`.
    expect(sanitize({ view: 'editor', zen: 'split' })).toEqual({ view: 'editor', zen: true });
    // Rich (RICH_SPEC §3) is kept: `rich.enabled` decides when the file opens.
    expect(sanitize({ view: 'rich', zen: 'rich' })).toEqual({ view: 'rich', zen: true });
  });

  it('round-trips selections (main first) and folds', () => {
    let s = state();
    s = s.update({
      selection: EditorSelection.create(
        [EditorSelection.range(0, 2), EditorSelection.cursor(9)],
        1,
      ),
      effects: restoreSpec(s, { folds: [[4, 7]] }, true).effects,
    }).state;
    const saved = captureEditor(s);
    expect(saved.selections).toEqual([
      { anchor: 9, head: 9 },
      { anchor: 0, head: 2 },
    ]);
    expect(saved.folds).toEqual([[4, 7]]);

    const fresh = state();
    const spec = restoreSpec(fresh, saved, false);
    const restored = fresh.update({ selection: spec.selection, effects: spec.effects }).state;
    expect(restored.selection.main.head).toBe(9);
    expect(restored.selection.ranges).toHaveLength(2);
    expect(folds(restored)).toEqual([[4, 7]]);
  });

  it('keeps the command-line cursor and clamps to a shorter file', () => {
    const s = state();
    expect(
      restoreSpec(s, { selections: [{ anchor: 1, head: 1 }] }, true).selection,
    ).toBeUndefined();
    const spec = restoreSpec(
      s,
      { selections: [{ anchor: 999, head: 999 }], folds: [[50, 60]] },
      false,
    );
    expect(spec.selection?.main.head).toBe(text.length);
    expect(spec.effects).toHaveLength(0);
  });
});
