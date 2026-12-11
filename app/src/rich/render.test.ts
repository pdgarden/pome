import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRichRender } from './render';

function setup(size = 10) {
  let text = 'a';
  const rendered: string[] = [];
  const applied: string[] = [];
  const large: boolean[] = [];
  const r = createRichRender({
    text: () => text,
    size: () => size,
    largeFile: 100,
    render: (t) => {
      rendered.push(t);
      return Promise.resolve({ blocks: [], renderMs: 1 });
    },
    apply: (t) => applied.push(t),
    large: (on) => large.push(on),
  });
  return { r, rendered, applied, large, setText: (t: string) => (text = t) };
}

describe('Rich render (Rich §2)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders only while shown in Rich, after the debounce', async () => {
    const h = setup();
    h.r.changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.rendered).toEqual([]); // not in Rich: nothing
    h.r.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.applied).toEqual(['a']);
    h.setText('ab');
    h.r.changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.rendered).toEqual(['a']); // debounced: not on the keystroke
    await vi.advanceTimersByTimeAsync(100);
    expect(h.applied).toEqual(['a', 'ab']);
  });

  it('shown again unchanged: the last render, no new one', async () => {
    const h = setup();
    h.r.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    h.r.setActive(false);
    h.r.setActive(true);
    expect(h.rendered).toEqual(['a']);
    expect(h.applied).toEqual(['a', 'a']);
  });

  it('above the large-file threshold: no render, the banner', async () => {
    const h = setup(1000);
    h.r.setActive(true);
    h.r.changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.rendered).toEqual([]);
    expect(h.large.at(-1)).toBe(true);
    h.r.setActive(false);
    expect(h.large.at(-1)).toBe(false);
  });
});
