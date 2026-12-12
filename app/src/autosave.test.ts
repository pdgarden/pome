import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoSave, type AutoSaveMode } from './autosave';
import { Debouncer } from './debounce';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Debouncer', () => {
  it('runs after the last trigger, and at least every maxWait', () => {
    const run = vi.fn();
    const d = new Debouncer(run, 1000, 2000);
    d.trigger();
    vi.advanceTimersByTime(900);
    d.trigger();
    vi.advanceTimersByTime(900);
    expect(run).not.toHaveBeenCalled();
    d.trigger();
    vi.advanceTimersByTime(200); // 2000 since the first trigger
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cancel and flush', () => {
    const run = vi.fn();
    const d = new Debouncer(run, 100);
    d.trigger();
    d.cancel();
    vi.advanceTimersByTime(200);
    d.flush();
    expect(run).not.toHaveBeenCalled();
    d.trigger();
    d.flush();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('AutoSave', () => {
  function make(
    mode: AutoSaveMode,
    canSave = true,
  ): { a: AutoSave; save: ReturnType<typeof vi.fn> } {
    const save = vi.fn();
    return { a: new AutoSave({ mode, canSave: () => canSave, save }), save };
  }

  it('off never saves', () => {
    const { a, save } = make('off');
    a.changed();
    a.focusLost();
    vi.advanceTimersByTime(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it('afterDelay saves 1 s after the last change', () => {
    const { a, save } = make('afterDelay');
    a.changed();
    vi.advanceTimersByTime(999);
    a.changed();
    vi.advanceTimersByTime(999);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('afterDelay uses files.autoSaveDelay, changed live', () => {
    const save = vi.fn();
    const a = new AutoSave({ mode: 'afterDelay', delayMs: 3000, canSave: () => true, save });
    a.changed();
    vi.advanceTimersByTime(2999);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
    a.setDelay(500);
    a.changed();
    vi.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('afterDelay waits while busy (a completion popup open), then saves', () => {
    const save = vi.fn();
    let busy = true;
    const a = new AutoSave({ mode: 'afterDelay', canSave: () => true, busy: () => busy, save });
    a.changed();
    vi.advanceTimersByTime(3000);
    expect(save).not.toHaveBeenCalled();
    busy = false;
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('onFocusChange saves when focus leaves, only if it can', () => {
    const { a, save } = make('onFocusChange');
    a.changed();
    vi.advanceTimersByTime(5000);
    expect(save).not.toHaveBeenCalled();
    a.focusLost();
    expect(save).toHaveBeenCalledTimes(1);
    const other = make('onFocusChange', false);
    other.a.focusLost();
    expect(other.save).not.toHaveBeenCalled();
  });
});
