// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn(() => Promise.resolve());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const perf = await import('./perf');

describe('percentile', () => {
  it('uses the nearest rank', () => {
    const xs = Array.from({ length: 100 }, (_, i) => 100 - i); // 100…1
    expect(perf.percentile(xs, 50)).toBe(50);
    expect(perf.percentile(xs, 95)).toBe(95);
    expect(perf.percentile(xs, 100)).toBe(100);
    expect(perf.percentile([7], 95)).toBe(7);
    expect(perf.percentile([], 50)).toBeNaN();
  });
});

describe('isTypingKey', () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
  it('keeps keys that edit text', () => {
    expect(perf.isTypingKey(key({ key: 'a' }))).toBe(true);
    expect(perf.isTypingKey(key({ key: 'Backspace' }))).toBe(true);
    expect(perf.isTypingKey(key({ key: 'Enter' }))).toBe(true);
  });
  it('drops shortcuts and navigation', () => {
    expect(perf.isTypingKey(key({ key: 's', metaKey: true }))).toBe(false);
    expect(perf.isTypingKey(key({ key: 'ArrowDown' }))).toBe(false);
    expect(perf.isTypingKey(key({ key: 'Shift' }))).toBe(false);
  });
});

describe('perfLog', () => {
  beforeEach(() => invoke.mockClear());
  it('keeps lines until the log is known to be on, then drops them when off', () => {
    perf.perfLog('early');
    expect(invoke).not.toHaveBeenCalled();
    perf.setPerfEnabled(true);
    expect(invoke).toHaveBeenCalledWith('perf_log', expect.objectContaining({ line: 'early' }));
    perf.perfLog('late');
    expect(invoke).toHaveBeenCalledTimes(2);
    perf.setPerfEnabled(false);
    perf.perfLog('ignored');
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it('timestamps lines on the wall clock', () => {
    perf.setPerfEnabled(true);
    perf.perfLog('at origin', 0);
    expect(invoke).toHaveBeenLastCalledWith('perf_log', {
      line: 'at origin',
      at: performance.timeOrigin,
    });
  });
});
