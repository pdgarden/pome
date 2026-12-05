// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../preview/page';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(() => Promise.resolve(new ArrayBuffer(0))),
  convertFileSrc: (p: string) => p,
}));

const { createPreview, LARGE_FILE } = await import('./preview');

function setup(size: number) {
  const parent = document.createElement('div');
  let n = size;
  const preview = createPreview(parent, {
    doc: 'd1',
    text: () => '',
    size: () => n,
    dir: () => null,
    file: () => null,
    theme: () => ['light', 'light', 'github'],
    prefs: () => ({ ...DEFAULT_PREFS, justify: false }),
    view: () => 'preview',
    onFocus: () => undefined,
    wantsFocus: () => false,
  });
  return { parent, preview, setSize: (s: number) => (n = s) };
}

describe('large file pause (§13)', () => {
  it('above 5 MB: notice instead of the iframe; Render anyway mounts it', () => {
    const { parent, preview } = setup(LARGE_FILE + 1);
    preview.setActive(true);
    expect(parent.querySelector('.preview-paused')).not.toBeNull();
    expect(parent.querySelector('iframe')).toBeNull();
    parent.querySelector<HTMLButtonElement>('.preview-paused button')?.click();
    expect(parent.querySelector('.preview-paused')).toBeNull();
    expect(parent.querySelector('iframe')).not.toBeNull();
  });

  it('a document growing past the limit pauses; shrinking resumes', () => {
    const { parent, preview, setSize } = setup(10);
    preview.setActive(true);
    expect(parent.querySelector('iframe')).not.toBeNull();
    setSize(LARGE_FILE + 1);
    preview.changed();
    expect(parent.querySelector('.preview-paused')).not.toBeNull();
    setSize(10);
    preview.changed();
    expect(parent.querySelector('.preview-paused')).toBeNull();
  });
});

describe('render generations', () => {
  it('a recreated preview of the same document sends newer generations', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const calls = vi.mocked(invoke).mock.calls;
    const sent = (): number[] =>
      calls
        .filter(([cmd]) => cmd === 'render_preview')
        .map(([, args]) => (args as { generation: number }).generation);
    const first = setup(10).preview;
    first.setActive(true);
    first.dispose(); // released in the background (§13.1)
    const before = sent();
    setup(10).preview.setActive(true); // the same document, shown again
    const after = sent();
    expect(after.length).toBe(before.length + 1);
    // The render thread answers "superseded" to a generation not above its last one.
    expect(after[after.length - 1]).toBeGreaterThan(Math.max(...before));
  });
});
