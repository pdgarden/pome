// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { StatusBar, type StatusState } from './statusbar';

const state = (o: Partial<StatusState> = {}): StatusState => ({
  hint: null,
  line: 1,
  col: 1,
  selections: 1,
  dirty: false,
  readOnly: false,
  encoding: 'UTF-8',
  eol: 'LF',
  view: 'editor',
  theme: 'auto',
  syncScroll: true,
  indentation: 'Spaces: 2',
  root: '/x/repo',
  windows: 1,
  ...o,
});

describe('status bar window count', () => {
  it('shows only with several windows and opens the switcher', () => {
    const bar = document.createElement('div');
    const run = vi.fn();
    const sb = new StatusBar(bar, { run, keyFor: () => undefined, viewMenu: vi.fn() });
    const item = bar.querySelector<HTMLButtonElement>('button.windows');
    sb.update(state());
    expect(item?.hidden).toBe(true);
    sb.update(state({ windows: 3 }));
    expect(item?.hidden).toBe(false);
    expect(item?.textContent).toBe('⧉ 3 windows');
    item?.click();
    expect(run).toHaveBeenCalledWith('window.switch');
  });
});

describe('status bar view switcher (§6, gate G1)', () => {
  it("shows the current view's name; a click opens the views menu", () => {
    const bar = document.createElement('div');
    const run = vi.fn();
    const viewMenu = vi.fn();
    const sb = new StatusBar(bar, { run, keyFor: () => undefined, viewMenu });
    const item = bar.querySelector<HTMLButtonElement>('button.view-switch');
    sb.update(state());
    expect(item?.textContent).toBe('Editor');
    sb.update(state({ view: 'rich' }));
    expect(item?.textContent).toBe('Rich');
    expect(bar.querySelector('button.zen')).toBeNull();
    item?.click();
    expect(viewMenu).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });
});
