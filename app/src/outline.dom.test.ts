// @vitest-environment happy-dom
/** The outline panel (EDITOR_SPEC §5.6). */
import { codeFolding, foldedRanges, foldEffect } from '@codemirror/language';
import { ChangeSet, EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clampOutline, outlineBlocked } from './layout';
import { goBack, navHistory } from './nav-history';
import { currentSection, mapStarts, Outline, REFRESH_MS } from './outline';
import { parsed } from './test-state';

describe('when the panel shows', () => {
  it('Editor and Rich, not in Zen, from 800 px', () => {
    expect(outlineBlocked('editor', false, 800)).toBeNull();
    expect(outlineBlocked('rich', false, 1400)).toBeNull();
    expect(outlineBlocked('rich', false, 799)).toMatch(/narrow/);
    expect(outlineBlocked('rich', true, 1400)).toMatch(/Zen/);
    expect(outlineBlocked('split', false, 1400)).toMatch(/Editor and Rich/);
    expect(outlineBlocked('preview', false, 1400)).toMatch(/Editor and Rich/);
  });
});

describe('width', () => {
  it('180 to 400 px, at least 480 px left to the text', () => {
    expect(clampOutline(240, 1400)).toBe(240);
    expect(clampOutline(20, 1400)).toBe(180);
    expect(clampOutline(900, 1400)).toBe(400);
    expect(clampOutline(400, 800)).toBe(320);
    expect(clampOutline(251.4, 1400)).toBe(251);
  });
});

describe('positions', () => {
  it('the current section is the last heading at or above the line', () => {
    const starts = [10, 50, 90];
    expect(currentSection(starts, 9)).toBe(-1);
    expect(currentSection(starts, 10)).toBe(0);
    expect(currentSection(starts, 89)).toBe(1);
    expect(currentSection(starts, 1000)).toBe(2);
    expect(currentSection([], 5)).toBe(-1);
  });

  it('follow the edits', () => {
    const at = (from: number, insert: string): ChangeSet => ChangeSet.of({ from, insert }, 100);
    expect(mapStarts([10, 50], at(0, 'abc'))).toEqual([13, 53]);
    expect(mapStarts([10, 50], at(10, '\n'))).toEqual([11, 51]);
    expect(mapStarts([10, 50], at(20, 'x'))).toEqual([10, 51]);
    expect(mapStarts([10, 50], ChangeSet.of({ from: 0, to: 5 }, 100))).toEqual([5, 45]);
  });
});

const DOC = [
  '---',
  '# yaml comment',
  '---',
  'intro',
  '# One',
  '## One *a*',
  '#### deep',
  'text',
  '```sh',
  '# not a heading',
  '```',
  '# Two <b>x</b>',
  'end',
].join('\n');

describe('Outline', () => {
  let view: EditorView;
  let outline: Outline;
  let root: HTMLElement;
  const focusEditor = vi.fn();
  const resize = vi.fn((width: number) => outline.setWidth(width));
  const save = vi.fn();

  const labels = (): string[] =>
    [...root.querySelectorAll('button')].map((b) => b.textContent ?? '');
  const current = (): string | null =>
    root.querySelector('button[aria-current]')?.textContent ?? null;
  const cursor = (text: string): void =>
    view.dispatch({ selection: EditorSelection.cursor(view.state.doc.toString().indexOf(text)) });
  const state = (doc: string): EditorState =>
    parsed(
      EditorState.create({
        doc,
        extensions: [
          markdown({ base: markdownLanguage }),
          codeFolding(),
          navHistory,
          EditorView.updateListener.of((u) => outline.update(u)),
        ],
      }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    for (const f of [focusEditor, resize, save]) f.mockClear();
    document.body.innerHTML = '<nav id="outline"></nav><div id="pane"></div>';
    root = document.getElementById('outline') as HTMLElement;
    view = new EditorView({
      state: state(DOC),
      parent: document.getElementById('pane') as HTMLElement,
    });
    outline = new Outline(root, view, { focusEditor, perfLog: () => undefined, resize, save });
    outline.setWidth(240);
  });
  afterEach(() => {
    view.destroy();
    vi.useRealTimers();
  });

  it('lists h1–h3 nested; not front matter, code, h4', () => {
    expect(labels()).toEqual(['One', 'One a', 'Two <b>x</b>']);
    expect(root.querySelector('li li button')?.textContent).toBe('One a');
  });

  it('titles are text, never HTML, whole in the tooltip', () => {
    expect(root.querySelector('b')).toBeNull();
    expect([...root.querySelectorAll('button')].at(-1)?.title).toBe('Two <b>x</b>');
  });

  it('marks the section of the cursor', () => {
    expect(current()).toBeNull();
    cursor('intro');
    expect(current()).toBeNull();
    cursor('# One');
    expect(current()).toBe('One');
    cursor('text'); // under an h4: its h2
    expect(current()).toBe('One a');
    cursor('end');
    expect(current()).toBe('Two <b>x</b>');
  });

  it('rebuilds after a pause, only when the headings changed', () => {
    const { builds } = outline;
    view.dispatch({ changes: { from: DOC.indexOf('intro'), insert: 'more ' } });
    vi.advanceTimersByTime(REFRESH_MS + 50);
    expect(outline.builds).toBe(builds);
    const at = view.state.doc.toString().indexOf('# One') + 2;
    view.dispatch({ changes: { from: at, insert: 'Number ' } });
    expect(labels()[0]).toBe('One');
    vi.advanceTimersByTime(REFRESH_MS + 50);
    expect(outline.builds).toBe(builds + 1);
    expect(labels()[0]).toBe('Number One');
  });

  it('says when there is no heading', () => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'plain' } });
    vi.advanceTimersByTime(REFRESH_MS + 50);
    expect(labels()).toEqual([]);
    expect(root.textContent).toContain('No headings');
  });

  it('nothing is read while hidden; up to date when shown again', () => {
    outline.setWidth(0);
    const { builds } = outline;
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n\n# Three' } });
    vi.advanceTimersByTime(1000);
    expect(outline.builds).toBe(builds);
    outline.setWidth(240);
    expect(labels().at(-1)).toBe('Three');
  });

  it('another document: its own list at once', () => {
    view.setState(state('# Other\n'));
    outline.documentChanged();
    expect(labels()).toEqual(['Other']);
    expect(current()).toBe('Other');
  });

  it('a click jumps to where the heading is now, unfolds around it, and back returns', () => {
    const from = DOC.indexOf('# One') + '# One'.length;
    view.dispatch({ effects: foldEffect.of({ from, to: DOC.indexOf('\n# Two') }) });
    expect(foldedRanges(view.state).size).toBe(1);
    view.dispatch({ changes: { from: DOC.indexOf('intro'), insert: 'xx' } });
    expect(foldedRanges(view.state).size).toBe(1);
    (root.querySelector('li li button') as HTMLElement).click();
    expect(view.state.selection.main.head).toBe(DOC.indexOf('## One') + 2);
    expect(foldedRanges(view.state).size).toBe(0);
    expect(focusEditor).toHaveBeenCalledOnce();
    expect(current()).toBe('One a');
    goBack(view);
    expect(view.state.selection.main.head).toBe(0);
  });

  describe('the right edge', () => {
    let edge: HTMLElement;
    const pointer = (type: string, clientX: number): boolean =>
      edge.dispatchEvent(new PointerEvent(type, { clientX, button: 0, pointerId: 1 }));

    beforeEach(() => {
      edge = document.querySelector('.outline-resize') as HTMLElement;
      edge.setPointerCapture = () => undefined;
      edge.hasPointerCapture = () => false;
      Object.defineProperty(root, 'offsetWidth', { value: 240 });
      Object.defineProperty(root.parentElement, 'clientWidth', { value: 1400, configurable: true });
    });
    afterEach(() => {
      delete (document.body as { clientWidth?: number }).clientWidth;
    });

    it('is on the border, gone with the panel', () => {
      expect(edge.style.left).toBe('237px');
      outline.setWidth(0);
      expect(edge.hidden).toBe(true);
    });

    it('dragged: resizes live, saves once at the end', () => {
      pointer('pointerdown', 241);
      pointer('pointermove', 271);
      pointer('pointermove', 301);
      expect(resize.mock.calls).toEqual([[270], [300]]);
      expect(edge.style.left).toBe('297px');
      expect(save).not.toHaveBeenCalled();
      pointer('pointerup', 301);
      expect(save.mock.calls).toEqual([[300]]);
      pointer('pointermove', 350);
      expect(resize).toHaveBeenCalledTimes(2);
      expect(document.body.classList.contains('dragging')).toBe(false);
    });

    it('a plain click saves nothing; a double click resets', () => {
      pointer('pointerdown', 241);
      pointer('pointerup', 241);
      expect(save).not.toHaveBeenCalled();
      edge.dispatchEvent(new MouseEvent('dblclick'));
      expect(resize.mock.calls).toEqual([[240]]);
      expect(save.mock.calls).toEqual([[240]]);
    });
  });
});
