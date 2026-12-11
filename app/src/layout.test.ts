import { describe, expect, it } from 'vitest';
import {
  computeRects,
  defaultView,
  dragDivider,
  editorShown,
  layoutTree,
  nextInCycle,
  paneOf,
  paneOrder,
  previewShown,
  splitSize,
  type LayoutNode,
  type View,
  type ViewState,
} from './layout';

const base: ViewState = { view: 'split', orientation: 'row', swapped: false, ratio: 0.5 };
const area = { x: 0, y: 0, w: 1200, h: 800 };

describe('layoutTree / computeRects', () => {
  it('single views use the whole area', () => {
    expect(computeRects(layoutTree({ ...base, view: 'editor' }), area)).toEqual({
      panes: { editor: area },
      dividers: [],
    });
    expect(computeRects(layoutTree({ ...base, view: 'preview' }), area).panes).toEqual({
      preview: area,
    });
  });

  it('Rich is the editor pane alone (RICH_SPEC §3)', () => {
    expect(computeRects(layoutTree({ ...base, view: 'rich' }), area).panes).toEqual({
      editor: area,
    });
    expect(paneOf('rich')).toBe('editor');
    expect(paneOf('split')).toBeNull();
    expect(editorShown('rich') && !previewShown('rich')).toBe(true);
  });

  it('Cycle Views follows the cycleViews list (§6)', () => {
    const list: View[] = ['rich', 'split', 'preview'];
    expect(nextInCycle('rich', list, true)).toBe('split');
    expect(nextInCycle('split', list, true)).toBe('preview');
    expect(nextInCycle('preview', list, true)).toBe('rich');
    // From a view not in the list: the first one.
    expect(nextInCycle('editor', list, true)).toBe('rich');
    // Rich off: a listed rich is Editor.
    expect(nextInCycle('editor', list, false)).toBe('split');
    expect(nextInCycle('preview', list, false)).toBe('editor');
    expect(nextInCycle('editor', ['rich', 'editor'], false)).toBe('editor');
    expect(nextInCycle('split', [], true)).toBe('split');
  });

  it('split side by side, editor left by default', () => {
    const r = computeRects(layoutTree({ ...base, ratio: 0.4 }), area);
    expect(r.panes.editor).toEqual({ x: 0, y: 0, w: 480, h: 800 });
    expect(r.panes.preview).toEqual({ x: 480, y: 0, w: 720, h: 800 });
    expect(r.dividers).toHaveLength(1);
    expect(r.dividers[0]).toMatchObject({ x: 477, w: 6, orientation: 'row', path: [] });
  });

  it('swap and stacked orientation', () => {
    const r = computeRects(layoutTree({ ...base, swapped: true, orientation: 'column' }), area);
    expect(r.panes.preview).toEqual({ x: 0, y: 0, w: 1200, h: 400 });
    expect(r.panes.editor).toEqual({ x: 0, y: 400, w: 1200, h: 400 });
    expect(paneOrder(layoutTree({ ...base, swapped: true }))).toEqual(['preview', 'editor']);
  });

  it('keeps the minimum width of each pane', () => {
    expect(splitSize(1200, 0.1, 320)).toBe(320);
    expect(splitSize(1200, 0.95, 320)).toBe(880);
    // Not enough room for two minimums: halves.
    expect(splitSize(500, 0.2, 320)).toBe(250);
  });

  it('takes trees with more panes (third pane, §14)', () => {
    const tree = {
      kind: 'split',
      orientation: 'row',
      ratio: 0.5,
      children: [
        { kind: 'pane', pane: 'editor' },
        {
          kind: 'split',
          orientation: 'column',
          ratio: 0.5,
          children: [
            { kind: 'pane', pane: 'preview' },
            { kind: 'pane', pane: 'editor' },
          ],
        },
      ],
    } satisfies LayoutNode;
    const r = computeRects(tree, area);
    expect(r.dividers.map((d) => d.path)).toEqual([[], [1]]);
  });
});

describe('dragDivider', () => {
  it('moves the ratio within the minimums', () => {
    expect(dragDivider(base, 600, 1200)).toEqual({ ratio: 0.5 });
    expect(dragDivider(base, 320, 1200)).toEqual({ ratio: 320 / 1200 });
  });

  it('collapses a pane dragged below its minimum', () => {
    expect(dragDivider(base, 319, 1200)).toEqual({ collapse: 'editor' });
    expect(dragDivider(base, 1000, 1200)).toEqual({ collapse: 'preview' });
    expect(dragDivider({ ...base, swapped: true }, 100, 1200)).toEqual({ collapse: 'preview' });
  });

  it('stacked panes use the stacked minimum', () => {
    const s = { ...base, orientation: 'column' } as const;
    expect(dragDivider(s, 200, 800)).toEqual({ ratio: 0.25 });
    expect(dragDivider(s, 100, 800)).toEqual({ collapse: 'editor' });
  });
});

it('default view depends on the window width (§6)', () => {
  expect(defaultView(1200)).toBe('split');
  expect(defaultView(1099)).toBe('rich');
});
