// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INFO_MS, ProblemToast, Toasts } from './toast';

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

  it('a problem: one toast, replaced, removed once fixed', () => {
    const root = document.createElement('div');
    const toasts = new Toasts(root);
    const p = new ProblemToast(toasts, [{ label: 'Open settings', run: () => undefined }]);
    p.set(null);
    expect(root.children).toHaveLength(0);
    p.set('line 1');
    p.set('line 2');
    expect(root.children).toHaveLength(1);
    expect(root.textContent).toContain('line 2');
    toasts.show('other', { kind: 'error' });
    p.set(null);
    expect(root.textContent).toContain('other');
    expect(root.textContent).not.toContain('line');
    // Dismissed: not shown again for the same problem.
    p.set('line 3');
    (root.querySelector('.toast:last-child .close') as HTMLButtonElement).click();
    p.set('line 3');
    expect(root.textContent).not.toContain('line 3');
    p.set(null);
    p.set('line 3');
    expect(root.textContent).toContain('line 3');
  });
  it('a problem saved from pome: no toast, an outside one stays until fixed or changed', () => {
    const root = document.createElement('div');
    const p = new ProblemToast(new Toasts(root), []);
    p.set('typed', true);
    expect(root.children).toHaveLength(0);
    // Another program rewrites the file, the same problem in it.
    p.set('typed');
    expect(root.textContent).toContain('typed');
    // A toggle writes another key: the problem is still there, unseen.
    p.set('typed', true);
    expect(root.children).toHaveLength(1);
    p.set('typed 2', true);
    expect(root.children).toHaveLength(0);
    expect(p.shown).toBe(false);
    p.set('outside');
    p.set(null, true);
    expect(root.children).toHaveLength(0);
  });
});
