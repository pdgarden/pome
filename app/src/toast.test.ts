// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INFO_MS, Toasts } from './toast';

describe('toasts', () => {
  afterEach(() => vi.useRealTimers());

  it('info fades, errors stay, duplicates are not stacked', () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    const t = new Toasts(root);
    t.show('saved');
    t.show('broken', { kind: 'error' });
    t.show('broken', { kind: 'error' });
    expect(root.children).toHaveLength(2);
    vi.advanceTimersByTime(INFO_MS);
    expect(root.textContent).not.toContain('saved');
    expect(root.textContent).toContain('broken');
    const run = vi.fn();
    t.show('panic', { kind: 'error', actions: [{ label: 'Open log folder', run }] });
    (root.querySelector('.toast:last-child button') as HTMLButtonElement).click();
    expect(run).toHaveBeenCalled();
    expect(root.textContent).not.toContain('panic');
  });
});
