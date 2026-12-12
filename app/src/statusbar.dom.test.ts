// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { StatusBar, type StatusState } from './statusbar';
import type { WindowItem } from './window-bar';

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
  theme: 'system',
  syncScroll: true,
  indentation: 'Spaces: 2',
  selection: null,
  root: '/x/repo',
  windows: [win('w-1', '/x/repo')],
  window: 'w-1',
  ...o,
});

function win(label: string, root: string): WindowItem {
  return { label, root, title: `t ${label}`, file: null };
}

function make(): {
  bar: HTMLElement;
  sb: StatusBar;
  run: ReturnType<typeof vi.fn>;
  focusWindow: ReturnType<typeof vi.fn>;
  moveWindow: ReturnType<typeof vi.fn>;
} {
  const bar = document.createElement('div');
  const run = vi.fn();
  const focusWindow = vi.fn();
  const moveWindow = vi.fn();
  const sb = new StatusBar(bar, {
    run,
    keyFor: () => undefined,
    viewMenu: vi.fn(),
    themeMenu: vi.fn(),
    focusWindow,
    moveWindow,
  });
  return { bar, sb, run, focusWindow, moveWindow };
}

const items = (bar: HTMLElement): HTMLButtonElement[] => [
  ...bar.querySelectorAll<HTMLButtonElement>('.window-bar button'),
];

describe('status bar window bar (§4.1, P1)', () => {
  it('one window: its root, unmarked; a click reveals it', () => {
    const { bar, sb, run } = make();
    sb.update(state());
    expect(items(bar).map((b) => b.textContent)).toEqual(['repo']);
    expect(items(bar)[0]?.classList.contains('current')).toBe(false);
    items(bar)[0]?.click();
    expect(run).toHaveBeenCalledWith('window.revealRoot');
  });

  it('several: opening order, own marked, disambiguated, a click focuses another', () => {
    const { bar, sb, run, focusWindow } = make();
    const windows = [win('w-1', '/a/docs'), win('w-2', '/b/docs'), win('w-3', '/c/notes')];
    sb.update(state({ windows, window: 'w-2', root: '/b/docs' }));
    const shown = items(bar);
    expect(shown.map((b) => b.textContent)).toEqual(['a/docs', 'b/docs', 'notes']);
    expect(shown.map((b) => b.classList.contains('current'))).toEqual([false, true, false]);
    expect(shown[0]?.title).toBe('/a/docs — t w-1 — switch to this window');
    shown[2]?.click();
    expect(focusWindow).toHaveBeenCalledWith('w-3');
    expect(run).not.toHaveBeenCalled();
    // A window closed: the bar follows.
    sb.update(state({ windows: windows.slice(1), window: 'w-2', root: '/b/docs' }));
    expect(items(bar).map((b) => b.textContent)).toEqual(['docs', 'notes']);
  });

  it('a drag reorders it; its click does nothing', () => {
    const { bar, sb, focusWindow, moveWindow } = make();
    const windows = [win('w-1', '/a'), win('w-2', '/b'), win('w-3', '/c')];
    sb.update(state({ windows, window: 'w-2', root: '/b' }));
    // Items 100 px wide side by side.
    items(bar).forEach((b, i) => {
      b.getBoundingClientRect = () => new DOMRect(i * 100, 0, 100, 20);
      b.setPointerCapture = () => undefined;
    });
    const ev = (type: string, x: number): PointerEvent =>
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: 5 });
    const first = items(bar)[0];
    if (!first) throw new Error('no item');
    first.dispatchEvent(ev('pointerdown', 50));
    first.dispatchEvent(ev('pointermove', 260));
    expect(items(bar)[2]?.classList.contains('drop-after')).toBe(true);
    // A windows-changed meanwhile waits for the drop.
    sb.update(
      state({ windows: windows.map((w) => ({ ...w, title: 'x' })), window: 'w-2', root: '/b' }),
    );
    expect(items(bar)[0]).toBe(first);
    first.dispatchEvent(ev('pointerup', 260));
    first.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(moveWindow).toHaveBeenCalledWith('w-1', 2);
    expect(focusWindow).not.toHaveBeenCalled();
    expect(items(bar).map((b) => b.textContent)).toEqual(['b', 'c', 'a']);
  });

  it('a press without a drag acts on release, though the bar redraws', () => {
    const { bar, sb, run, focusWindow, moveWindow } = make();
    const windows = [win('w-1', '/a'), win('w-2', '/b')];
    sb.update(state({ windows, window: 'w-2', root: '/b' }));
    const ev = (type: string, x: number): PointerEvent =>
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: 5 });
    for (const b of items(bar)) b.setPointerCapture = () => undefined;
    const [other, mine] = items(bar);
    other?.dispatchEvent(ev('pointerdown', 10));
    other?.dispatchEvent(ev('pointermove', 12));
    other?.dispatchEvent(ev('pointerup', 12));
    expect(other?.isConnected).toBe(false);
    expect(focusWindow).toHaveBeenCalledExactlyOnceWith('w-1');
    // The mouse's own click (if it ever comes) doesn't act twice.
    other?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(focusWindow).toHaveBeenCalledOnce();
    mine?.dispatchEvent(ev('pointerdown', 110));
    mine?.dispatchEvent(ev('pointerup', 110));
    expect(run).toHaveBeenCalledWith('window.revealRoot');
    expect(moveWindow).not.toHaveBeenCalled();
  });

  it('a window without a root shows its file, else Untitled', () => {
    const { bar, sb } = make();
    const windows = [win('w-1', '/r'), { ...win('w-2', ''), file: '/x/notes.md' }, win('w-3', '')];
    sb.update(state({ windows, window: 'w-1', root: '/r' }));
    expect(items(bar).map((b) => b.textContent)).toEqual(['r', 'notes.md', 'Untitled']);
  });
});

describe('status bar selection info (§10)', () => {
  it('shows the text bottom right, before the position, hidden without one', () => {
    const { bar, sb } = make();
    const el = bar.querySelector<HTMLElement>('.selection');
    sb.update(state());
    expect(el?.hidden).toBe(true);
    sb.update(state({ selection: '12 chars, 2 lines' }));
    expect(el?.hidden).toBe(false);
    expect(el?.textContent).toBe('12 chars, 2 lines');
    // After the spacer, just before `Ln, Col`.
    expect(el?.previousElementSibling?.className).toBe('spacer');
    expect(el?.nextElementSibling?.className).toBe('item position');
  });
});

describe('status bar view switcher (§6, gate G1)', () => {
  it("shows the current view's name; a click opens the views menu", () => {
    const bar = document.createElement('div');
    const run = vi.fn();
    const viewMenu = vi.fn();
    const sb = new StatusBar(bar, {
      run,
      keyFor: () => undefined,
      viewMenu,
      themeMenu: vi.fn(),
      focusWindow: vi.fn(),
      moveWindow: vi.fn(),
    });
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

describe('status bar theme item (§10)', () => {
  it("shows the entry's name; a click opens the themes menu", () => {
    const bar = document.createElement('div');
    const run = vi.fn();
    const themeMenu = vi.fn();
    const sb = new StatusBar(bar, {
      run,
      keyFor: () => undefined,
      viewMenu: vi.fn(),
      themeMenu,
      focusWindow: vi.fn(),
      moveWindow: vi.fn(),
    });
    const item = bar.querySelector<HTMLButtonElement>('button.theme-switch');
    sb.update(state());
    expect(item?.textContent).toBe('Theme: System');
    sb.update(state({ theme: 'github-dark' }));
    expect(item?.textContent).toBe('Theme: GitHub Dark');
    sb.update(state({ theme: 'solarized-light' }));
    expect(item?.textContent).toBe('Theme: Solarized Light');
    expect(item?.getAttribute('aria-haspopup')).toBe('menu');
    item?.click();
    expect(themeMenu).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });
});
