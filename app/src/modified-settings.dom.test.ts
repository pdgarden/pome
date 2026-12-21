// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModifiedSetting } from './change-setting';
import { modifiedItems, modifiedSettings, type ModifiedSettingsOptions } from './modified-settings';
import type { SettingsSchema } from './settings-editor';

const schema = JSON.parse(
  readFileSync(resolve('src-tauri/tests/settings-schema.json'), 'utf8'),
) as SettingsSchema;

const setting = (key: string, value: unknown, line: number, invalid = false): ModifiedSetting => ({
  key,
  value,
  default: schema.properties[key]?.default,
  invalid,
  line,
});
const three = (): ModifiedSetting[] => [
  setting('preview.toc', false, 6),
  setting('editor.fontSize', 'big', 3, true),
  setting('theme', 'github-dark', 2),
];

describe('rows', () => {
  it('key, value, default, in the order of the sections', () => {
    const items = modifiedItems(schema, three(), '⌘⌫');
    expect(items.map((i) => [i.label, i.description, i.tag, i.detail, i.action])).toEqual([
      ['theme', 'github-dark', undefined, 'Default: system', '⌘⌫'],
      [
        'editor.fontSize',
        'big',
        'invalid',
        'Not used: expected a number from 6 to 72. Default: 14',
        '⌘⌫',
      ],
      ['preview.toc', 'false', undefined, 'Default: true', '⌘⌫'],
    ]);
  });

  it('nothing modified', () => {
    expect(modifiedItems(schema, [], '⌘⌫')).toEqual([
      { label: 'No settings changed', disabled: true, value: '' },
    ]);
  });
});

describe('the pick', () => {
  const tick = () => new Promise((r) => setTimeout(r));
  const field = () => document.querySelector<HTMLInputElement>('.quick-pick input');
  const labels = () =>
    [...document.querySelectorAll('.quick-pick [role=option] .label')].map((l) => l.textContent);
  const label = () =>
    document.querySelector('.quick-pick [aria-selected=true] .label')?.textContent;
  async function press(key: string, init: KeyboardEventInit = {}) {
    field()?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    );
    await tick();
  }

  async function start(enter: 'show' | 'reset', o: Partial<ModifiedSettingsOptions> = {}) {
    const s = {
      file: three(),
      open: vi.fn<ModifiedSettingsOptions['open']>(),
      reset: vi.fn((key: string) => {
        s.file = s.file.filter((m) => m.key !== key);
        return Promise.resolve();
      }),
      onError: vi.fn(),
      onUnreadable: vi.fn(),
      restoreFocus: vi.fn(),
      applied: (): void => undefined,
      done: false,
    };
    void modifiedSettings({
      enter,
      schema: () => Promise.resolve(schema),
      modified: () => Promise.resolve(s.file),
      reset: s.reset,
      open: s.open,
      onError: s.onError,
      onUnreadable: s.onUnreadable,
      onOpen: (applied) => (s.applied = applied),
      restoreFocus: s.restoreFocus,
      mac: true,
      ...o,
    }).then(() => (s.done = true));
    await tick();
    return s;
  }

  afterEach(async () => {
    while (field()) await press('Escape');
    document.body.replaceChildren();
  });

  it('Enter opens the file on the setting', async () => {
    const s = await start('show');
    expect(labels()).toEqual(['theme', 'editor.fontSize', 'preview.toc']);
    await press('ArrowDown');
    await press('Enter');
    expect(s.open).toHaveBeenCalledExactlyOnceWith(three()[1], schema);
    expect(s.restoreFocus).toHaveBeenCalledTimes(1);
    expect([s.done, field()]).toEqual([true, null]);
    expect(s.reset).not.toHaveBeenCalled();
  });

  it('Mod+Backspace resets rows one after the other, down to none', async () => {
    const s = await start('show');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('Backspace', { metaKey: true });
    expect([labels(), label()]).toEqual([['theme', 'editor.fontSize'], 'editor.fontSize']);
    await press('Backspace', { metaKey: true });
    await press('Backspace', { metaKey: true });
    expect(s.reset.mock.calls.map(([k]) => k)).toEqual(['preview.toc', 'editor.fontSize', 'theme']);
    expect(labels()).toEqual(['No settings changed']);
    await press('Backspace', { metaKey: true });
    await press('Enter');
    expect([s.done, s.open.mock.calls.length, s.reset.mock.calls.length]).toEqual([false, 0, 3]);
  });

  it('a click on the keys resets that row', async () => {
    const s = await start('show');
    document
      .querySelectorAll('.quick-pick .action')[2]
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await tick();
    expect(s.reset).toHaveBeenCalledExactlyOnceWith('preview.toc');
    expect(s.done).toBe(false);
  });

  it('"Reset Setting to Default…": Enter resets, the pick stays open', async () => {
    const s = await start('reset');
    const input = field();
    if (!input) throw new Error('no field');
    input.value = 'toc';
    input.dispatchEvent(new Event('input'));
    await press('Enter');
    expect(s.reset).toHaveBeenCalledExactlyOnceWith('preview.toc');
    expect([s.done, s.open.mock.calls.length]).toEqual([false, 0]);
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(labels()).toEqual(['theme', 'editor.fontSize']);
  });

  it('a failed reset keeps the row', async () => {
    const s = await start('reset');
    s.reset.mockImplementationOnce(() => Promise.reject(new Error('read-only')));
    await press('Enter');
    expect(s.onError).toHaveBeenCalledTimes(1);
    expect(labels()).toHaveLength(3);
    await press('Enter');
    expect(labels()).toHaveLength(2);
  });

  it('follows a change made meanwhile', async () => {
    const s = await start('show');
    s.file = [setting('theme', 'solarized-dark', 2)];
    s.applied();
    await tick();
    expect(labels()).toEqual(['theme']);
    expect(document.querySelector('.quick-pick .description')?.textContent).toBe('solarized-dark');
  });

  it('a broken file: said, no pick', async () => {
    const s = await start('show', { modified: () => Promise.reject(new Error('syntax error')) });
    expect(s.onUnreadable).toHaveBeenCalledTimes(1);
    expect([s.done, field()]).toEqual([true, null]);
  });

  it('unsaved settings.json: asked first', async () => {
    const unsaved = { save: vi.fn(() => Promise.resolve(true)), show: vi.fn() };
    await start('show', { unsaved });
    expect(labels()).toHaveLength(2);
    await press('Enter');
    expect(unsaved.save).toHaveBeenCalledTimes(1);
    expect(labels()).toHaveLength(3);
  });
});
