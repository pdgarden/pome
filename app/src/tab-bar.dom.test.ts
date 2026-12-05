// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { TabBar, type TabItem } from './tab-bar';
import { cycleIndex, cycleTabs } from './tab-switcher';

globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
} as unknown as typeof ResizeObserver;

const item = (id: string, o: Partial<TabItem> = {}): TabItem => ({
  id,
  label: `${id}.md`,
  title: `/x/${id}.md`,
  dirty: false,
  readOnly: false,
  active: false,
  ...o,
});

function setup() {
  const root = document.createElement('div');
  document.body.append(root);
  const host = {
    activate: vi.fn(),
    close: vi.fn(),
    move: vi.fn(),
    menu: vi.fn(),
    list: vi.fn(),
    detach: vi.fn(),
  };
  return { root, host, bar: new TabBar(root, host) };
}

const labels = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.tab-label')].map((e) => e.textContent ?? '');

describe('TabBar', () => {
  it('renders, reorders and removes tabs by id', () => {
    const { root, bar } = setup();
    bar.render([item('a', { active: true }), item('b', { dirty: true }), item('c')]);
    expect(labels(root)).toEqual(['a.md', 'b.md', 'c.md']);
    const b = root.querySelector('[data-id="b"]');
    expect(b?.classList.contains('dirty')).toBe(true);
    expect(root.querySelector('.tab.active')?.getAttribute('data-id')).toBe('a');
    bar.render([item('c'), item('b', { readOnly: true })]);
    expect(labels(root)).toEqual(['c.md', 'b.md']);
    // Same element, updated in place.
    expect(root.querySelector('[data-id="b"]')).toBe(b);
    expect((b?.querySelector('.tab-lock') as HTMLElement).hidden).toBe(false);
  });

  it('close button, middle-click and context menu reach the host', () => {
    const { root, host, bar } = setup();
    bar.render([item('a'), item('b')]);
    (root.querySelector('[data-id="b"] .tab-close') as HTMLElement).click();
    expect(host.close).toHaveBeenCalledWith('b');
    const a = root.querySelector('[data-id="a"]') as HTMLElement;
    a.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
    expect(host.close).toHaveBeenCalledWith('a');
    a.dispatchEvent(new MouseEvent('contextmenu', { clientX: 5, clientY: 6, bubbles: true }));
    expect(host.menu).toHaveBeenCalledWith('a', 5, 6);
  });

  it('a tab dropped outside the window is detached at the screen point', () => {
    const { root, host, bar } = setup();
    bar.render([item('a'), item('b')]);
    const b = root.querySelector('[data-id="b"]') as HTMLElement;
    b.setPointerCapture ??= () => undefined;
    const ev = (type: string, x: number, y: number): PointerEvent =>
      new PointerEvent(type, {
        button: 0,
        pointerId: 1,
        clientX: x,
        clientY: y,
        screenX: x + 100,
        screenY: y + 200,
        bubbles: true,
      });
    b.dispatchEvent(ev('pointerdown', 10, 10));
    b.dispatchEvent(ev('pointermove', 12, 60));
    b.dispatchEvent(ev('pointerup', 12, window.innerHeight + 40));
    expect(host.detach).toHaveBeenCalledWith('b', 112, window.innerHeight + 240);
    expect(host.move).not.toHaveBeenCalled();
  });
});

describe('tab switcher', () => {
  it('cycles with wrapping', () => {
    expect(cycleIndex(0, 1, 3)).toBe(1);
    expect(cycleIndex(0, -1, 3)).toBe(2);
    expect(cycleIndex(2, 1, 3)).toBe(0);
  });

  it('switches at once without Ctrl held; with it, on Ctrl release; Esc cancels', () => {
    const commit = vi.fn();
    const restoreFocus = vi.fn();
    const host = {
      items: () => ['a', 'b', 'c'].map((id) => ({ id, label: id, title: id })),
      commit,
      restoreFocus,
    };
    cycleTabs(host, 1, false);
    expect(commit).toHaveBeenLastCalledWith('b');
    cycleTabs(host, 1, true);
    cycleTabs(host, 1, true);
    expect(document.querySelector('.tab-switcher [aria-selected="true"]')?.textContent).toBe('c');
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    expect(commit).toHaveBeenLastCalledWith('c');
    expect(document.querySelector('.tab-switcher')).toBeNull();
    cycleTabs(host, -1, true);
    const list = document.querySelector('.tab-switcher') as HTMLElement;
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(restoreFocus).toHaveBeenCalled();
    expect(commit).toHaveBeenCalledTimes(2);
  });
});
