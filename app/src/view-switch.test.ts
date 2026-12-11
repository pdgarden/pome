import { describe, expect, it } from 'vitest';
import { cursorMove, planViewSwitch, type SwitchCapture } from './view-switch';

const editor = (cursor: { line: number; at: number } | null): SwitchCapture['editor'] => ({
  top: 40.5,
  cursor,
});

describe('planViewSwitch (EDITOR_SPEC §6)', () => {
  it('Editor → Preview: the cursor at its height if visible, else the top line', () => {
    expect(
      planViewSwitch('editor', 'preview', { editor: editor({ line: 50, at: 0.4 }) }, true),
    ).toEqual([{ kind: 'previewTo', line: 50, at: 0.4 }]);
    expect(planViewSwitch('editor', 'preview', { editor: editor(null) }, true)).toEqual([
      { kind: 'previewTo', line: 40.5, at: 0 },
    ]);
  });

  it('Editor → Split: editor kept; preview by the rule, or by scroll sync when on', () => {
    const cap = { editor: editor({ line: 50, at: 0.4 }) };
    expect(planViewSwitch('editor', 'split', cap, false)).toEqual([
      { kind: 'keepEditor' },
      { kind: 'previewTo', line: 50, at: 0.4 },
    ]);
    expect(planViewSwitch('editor', 'split', cap, true)).toEqual([
      { kind: 'keepEditor' },
      { kind: 'follow', driver: 'editor' },
    ]);
  });

  it('Preview → Editor / Split: the editor at the preview top line', () => {
    const cap = { preview: { top: 12.3 } };
    expect(planViewSwitch('preview', 'editor', cap, true)).toEqual([
      { kind: 'editorTo', line: 12.3 },
    ]);
    expect(planViewSwitch('preview', 'split', cap, false)).toEqual([
      { kind: 'keepPreview', line: 12.3 },
      { kind: 'editorTo', line: 12.3 },
    ]);
    expect(planViewSwitch('preview', 'split', cap, true)).toEqual([
      { kind: 'keepPreview', line: 12.3 },
      { kind: 'follow', driver: 'preview' },
    ]);
  });

  it('Split → Editor / Preview: the pane that stays keeps its place', () => {
    const cap = { editor: editor(null), preview: { top: 9 } };
    expect(planViewSwitch('split', 'editor', cap, true)).toEqual([{ kind: 'keepEditor' }]);
    expect(planViewSwitch('split', 'preview', cap, false)).toEqual([
      { kind: 'keepPreview', line: 9 },
    ]);
  });

  it('Editor ↔ Rich keep the editor top line; Rich ↔ Split / Preview as the Editor (RICH_SPEC §3)', () => {
    const cap = { editor: editor({ line: 50, at: 0.4 }) };
    expect(planViewSwitch('editor', 'rich', cap, true)).toEqual([{ kind: 'keepEditor' }]);
    expect(planViewSwitch('rich', 'editor', cap, true)).toEqual([{ kind: 'keepEditor' }]);
    expect(planViewSwitch('rich', 'preview', cap, true)).toEqual(
      planViewSwitch('editor', 'preview', cap, true),
    );
    expect(planViewSwitch('rich', 'split', cap, true)).toEqual(
      planViewSwitch('editor', 'split', cap, true),
    );
    const prev = { preview: { top: 12.3 } };
    expect(planViewSwitch('preview', 'rich', prev, true)).toEqual([
      { kind: 'editorTo', line: 12.3 },
    ]);
    expect(planViewSwitch('split', 'rich', { ...cap, ...prev }, true)).toEqual([
      { kind: 'keepEditor' },
    ]);
  });

  it('a preview never rendered gives nothing to place the editor from', () => {
    expect(planViewSwitch('preview', 'editor', {}, true)).toEqual([]);
    expect(planViewSwitch('split', 'split', { preview: { top: 1 } }, true)).toEqual([]);
  });
});

describe('cursorMove (Preview → Editor)', () => {
  it('kept inside the visible range, else moved to its first line', () => {
    expect(cursorMove(15, 10, 40)).toBeNull();
    expect(cursorMove(10, 10, 40)).toBeNull();
    expect(cursorMove(41, 10, 40)).toBe(10);
    expect(cursorMove(3, 10, 40)).toBe(10);
  });
});
