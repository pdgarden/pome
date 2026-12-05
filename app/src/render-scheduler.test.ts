import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RenderScheduler } from './render-scheduler';

interface Harness {
  s: RenderScheduler<string>;
  rendered: string[];
  applied: string[];
  failed: number[];
  setText: (t: string) => void;
}

/** `render` resolves after `delay(text)` ms; texts starting with `!` fail. */
function harness(delay: (text: string) => number = () => 0): Harness {
  let text = '';
  const h: Harness = {
    rendered: [],
    applied: [],
    failed: [],
    setText: (t) => (text = t),
    s: new RenderScheduler<string>({
      debounceMs: 150,
      maxWaitMs: 500,
      text: () => text,
      render: (t) => {
        h.rendered.push(t);
        const settle = (): Promise<string> =>
          t.startsWith('!') ? Promise.reject(new Error(t)) : Promise.resolve(t);
        const ms = delay(t);
        return ms === 0 ? settle() : new Promise((r) => setTimeout(r, ms)).then(settle);
      },
      apply: (r) => h.applied.push(r),
      fail: (_e, g) => h.failed.push(g),
    }),
  };
  return h;
}

describe('RenderScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders 150 ms after the last change', async () => {
    const h = harness();
    h.setText('a');
    h.s.changed();
    await vi.advanceTimersByTimeAsync(100);
    h.setText('ab');
    h.s.changed();
    await vi.advanceTimersByTimeAsync(149);
    expect(h.rendered).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.rendered).toEqual(['ab']);
    expect(h.applied).toEqual(['ab']);
  });

  it('renders at least every 500 ms during a continuous burst', async () => {
    const h = harness();
    for (let t = 0; t < 1200; t += 50) {
      h.setText(`t${t}`);
      h.s.changed();
      await vi.advanceTimersByTimeAsync(50);
    }
    // 1 200 ms of typing every 50 ms: renders at 500 and 1 000 ms.
    expect(h.rendered).toEqual(['t450', 't950']);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.rendered).toEqual(['t450', 't950', 't1150']);
  });

  it('never applies an old slow render over a newer one', async () => {
    const h = harness((t) => (t === 'slow' ? 1000 : 10));
    h.setText('slow');
    h.s.flush();
    h.setText('fast');
    h.s.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.rendered).toEqual(['slow', 'fast']);
    expect(h.applied).toEqual(['fast']);
  });

  it('ignores superseded results', async () => {
    let calls = 0;
    const applied: (string | null)[] = [];
    const s = new RenderScheduler<string>({
      debounceMs: 150,
      maxWaitMs: 500,
      text: () => 'x',
      render: () => Promise.resolve(++calls === 1 ? null : 'r'),
      apply: (r) => applied.push(r),
      fail: () => {},
    });
    s.flush();
    s.flush();
    await vi.runAllTimersAsync();
    expect(applied).toEqual(['r']);
  });

  it('reports a failure unless a newer render already landed', async () => {
    const h = harness((t) => (t === '!old' ? 1000 : 10));
    h.setText('!old');
    h.s.flush();
    h.setText('ok');
    h.s.flush();
    h.setText('!new');
    h.s.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.applied).toEqual(['ok']);
    expect(h.failed).toEqual([3]);
  });
});
