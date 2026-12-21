// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changeSetting,
  filterSettings,
  parseInput,
  settingItems,
  type ChangeSettingOptions,
  type ModifiedSetting,
} from './change-setting';
import type { SettingsSchema } from './settings-editor';

const schema = JSON.parse(
  readFileSync(resolve('src-tauri/tests/settings-schema.json'), 'utf8'),
) as SettingsSchema;
const keys = Object.keys(schema.properties).filter((k) => k !== '$schema');
const defaults = () => Object.fromEntries(keys.map((k) => [k, schema.properties[k]?.default]));

describe('rows', () => {
  it('every setting, by section, the changed ones marked', () => {
    const items = settingItems(schema, { ...defaults(), 'editor.rulers': [80, 100], theme: 'x' });
    expect(items.map((i) => i.value).sort()).toEqual([...keys].sort());
    expect([...new Set(items.map((i) => i.section))]).toEqual(schema.sections?.map((s) => s.title));
    expect(items.filter((i) => i.tag).map((i) => [i.label, i.description])).toEqual([
      ['theme', 'x'],
      ['editor.rulers', '[80, 100]'],
    ]);
    expect(items.find((i) => i.value === 'editor.rulers')?.ariaLabel).toMatch(
      /^editor\.rulers: \[80, 100\], modified\. \w/,
    );
  });

  it('modified and invalid ones can be reset', () => {
    const values = { ...defaults(), theme: 'github-dark' };
    const items = settingItems(schema, values, new Set(['editor.fontSize']), '⌘⌫');
    expect(items.filter((i) => i.action).map((i) => [i.label, i.tag, i.action])).toEqual([
      ['theme', 'modified', '⌘⌫'],
      ['editor.fontSize', 'invalid', '⌘⌫'],
    ]);
  });

  it('filtered by key, then by the words of the description and the values', () => {
    const items = settingItems(schema, defaults());
    const found = (q: string) => filterSettings(schema, items, q).map((r) => r.item.label);
    expect(found('wrap').slice(0, 2).sort()).toEqual(['editor.softWrap', 'editor.wrapColumn']);
    expect(found('solarized')).toContain('theme');
    expect(found('font px')).toContain('editor.fontSize');
    expect(found('')).toHaveLength(keys.length);
    expect(found('zzz')).toEqual([]);
    expect(new Set(found('e')).size).toBe(found('e').length);
  });

  it('checks what is typed', () => {
    const at = (key: string, text: string) => parseInput(schema, key, text);
    expect(at('editor.fontSize', '16')).toEqual({ value: 16 });
    expect(at('editor.fontSize', '200')).toEqual({
      error: 'editor.fontSize: expected a number from 6 to 72',
    });
    expect(at('editor.fontSize', '')).toHaveProperty('error');
    expect(at('editor.fontSize', '16, "theme": "system"')).toHaveProperty('error');
    expect(at('editor.rulers', '[80, 100]')).toEqual({ value: [80, 100] });
    expect(at('editor.rulers', '80')).toHaveProperty('error');
    expect(at('cycleViews', '["rich", "rich"]')).toHaveProperty('error');
    expect(at('editor.fontFamily', 'Menlo, "x"')).toEqual({ value: 'Menlo, "x"' });
    expect(at('editor.fontFamily', ' ')).toHaveProperty('error');
    expect(at('editor.insertTrigger', '')).toEqual({ value: '' });
  });
});

describe('the pick', () => {
  const tick = () => new Promise((r) => setTimeout(r));
  const field = () => document.querySelector<HTMLInputElement>('.quick-pick input');
  const rows = () => [...document.querySelectorAll('.quick-pick [role=option]')];
  const selected = () => document.querySelector('.quick-pick [aria-selected=true]');
  const label = () => selected()?.querySelector('.label')?.textContent;
  const value = () => selected()?.querySelector('.description')?.textContent;
  async function press(key: string, init: KeyboardEventInit = {}) {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    field()?.dispatchEvent(e);
    await tick();
    return e.defaultPrevented;
  }
  async function type(text: string) {
    const input = field();
    if (!input) throw new Error('no field');
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await tick();
  }

  async function start(
    unsaved?: { save: () => Promise<boolean>; show: () => void },
    modified: ModifiedSetting[] = [],
  ) {
    const s = {
      live: defaults(),
      write: vi.fn<ChangeSettingOptions['write']>(() => Promise.resolve()),
      reset: vi.fn<ChangeSettingOptions['reset']>(() => Promise.resolve()),
      onError: vi.fn(),
      restoreFocus: vi.fn(),
      applied: (): void => undefined,
      done: false,
    };
    void changeSetting({
      schema: () => Promise.resolve(schema),
      values: () => s.live,
      write: s.write,
      reset: s.reset,
      modified: () => Promise.resolve(modified),
      mac: true,
      onError: s.onError,
      onOpen: (applied) => (s.applied = applied),
      restoreFocus: s.restoreFocus,
      unsaved,
    }).then(() => (s.done = true));
    await tick();
    return s;
  }

  afterEach(async () => {
    while (field()) await press('Escape');
    document.body.replaceChildren();
  });

  it('flips booleans one after the other, staying open', async () => {
    const s = await start();
    expect(document.querySelectorAll('.quick-pick li.section')).toHaveLength(
      schema.sections?.length ?? 0,
    );
    await type('editor.softWrap');
    expect(document.querySelector('.quick-pick li.section')).toBeNull();
    expect([label(), value()]).toEqual(['editor.softWrap', 'true']);
    await press('Enter');
    expect([label(), value()]).toEqual(['editor.softWrap', 'false']);
    expect(selected()?.querySelector('.tag')?.textContent).toBe('modified');
    expect(document.querySelector('[role=status]')?.textContent).toMatch(
      /^editor\.softWrap: false, modified/,
    );
    await press('Enter');
    expect(value()).toBe('true');
    await type('preview.toc');
    await press('Enter');
    expect(s.write.mock.calls.map(([k, v]) => [k, v])).toEqual([
      ['editor.softWrap', false],
      ['editor.softWrap', true],
      ['preview.toc', !schema.properties['preview.toc']?.default],
    ]);
    await press('Escape');
    expect(s.done).toBe(true);
    expect(s.restoreFocus).toHaveBeenCalledTimes(1);
  });

  it('a row stays when its new value no longer matches the query', async () => {
    await start();
    await type('softwrap true');
    expect(rows()).toHaveLength(1);
    await press('Enter');
    expect([label(), value()]).toEqual(['editor.softWrap', 'false']);
  });

  it('an enum through its values, Esc back to the list', async () => {
    const s = await start();
    await type('theme');
    await press('Enter');
    expect(rows()).toHaveLength(schema.properties['theme']?.enum?.length ?? 0);
    expect(label()).toBe('system');
    expect(selected()?.querySelector('.tag')?.textContent).toBe('current · default');
    await press('Escape');
    expect([field()?.value, label()]).toEqual(['theme', 'theme']);
    await press('Enter');
    await press('ArrowDown');
    await press('Enter');
    expect(s.write).toHaveBeenCalledExactlyOnceWith('theme', 'github-light');
    expect([label(), value()]).toEqual(['theme', 'github-light']);
    expect(s.restoreFocus).not.toHaveBeenCalled();
  });

  it('a number or a list in a checked field', async () => {
    const s = await start();
    await type('editor.fontSize');
    await press('Enter');
    expect(field()?.value).toBe('14');
    await type('200');
    expect(label()).toBe('editor.fontSize: expected a number from 6 to 72');
    await press('Enter');
    expect(s.write).not.toHaveBeenCalled();
    await type('16');
    await press('Enter');
    expect(s.write).toHaveBeenLastCalledWith('editor.fontSize', 16);
    await type('editor.rulers');
    await press('Enter');
    expect(field()?.value).toBe('[]');
    await type('[80, 100]');
    await press('Enter');
    expect(s.write).toHaveBeenLastCalledWith('editor.rulers', [80, 100]);
    expect(value()).toBe('[80, 100]');
  });

  it('a click outside a sub-pick closes everything', async () => {
    const s = await start();
    await type('theme');
    await press('Enter');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await tick();
    expect([field(), s.done]).toEqual([null, true]);
    expect(s.restoreFocus).toHaveBeenCalledTimes(1);
  });

  it('a failed write goes back to the value in use', async () => {
    const s = await start();
    s.write.mockImplementationOnce(() => Promise.reject(new Error('read-only')));
    await type('editor.softWrap');
    await press('Enter');
    expect(value()).toBe('true');
    expect(s.onError).toHaveBeenCalledTimes(1);
  });

  it('Mod+Backspace resets a modified row, in place', async () => {
    const s = await start();
    await type('editor.softWrap');
    // Not modified: the key is the field's.
    expect(await press('Backspace', { metaKey: true })).toBe(false);
    await press('Enter');
    expect(selected()?.querySelector('.action')?.textContent).toBe('⌘⌫');
    expect(await press('Backspace')).toBe(false);
    expect(await press('Backspace', { metaKey: true })).toBe(true);
    expect(s.reset).toHaveBeenCalledExactlyOnceWith('editor.softWrap');
    expect([label(), value()]).toEqual(['editor.softWrap', 'true']);
    expect(selected()?.querySelector('.tag, .action')).toBeNull();
    expect(s.write).toHaveBeenCalledTimes(1);
  });

  it('a value that is wrong in the file: reset, or set to its default', async () => {
    const wrong = {
      key: 'editor.fontSize',
      value: 'big',
      default: 14,
      invalid: true,
      line: 2,
    };
    const s = await start(undefined, [wrong]);
    const tag = () => selected()?.querySelector('.tag')?.textContent;
    await type('editor.fontSize');
    expect([value(), tag()]).toEqual(['14', 'invalid']);
    s.reset.mockImplementationOnce(() => Promise.reject(new Error('read-only')));
    await press('Backspace', { metaKey: true });
    expect([s.onError.mock.calls.length, tag()]).toEqual([1, 'invalid']);
    await press('Enter');
    await press('Enter');
    expect(s.write).toHaveBeenCalledExactlyOnceWith('editor.fontSize', 14);
    expect(tag()).toBeUndefined();
  });

  it('follows the settings applied meanwhile', async () => {
    const s = await start();
    await type('editor.softWrap');
    await press('Enter');
    s.live = { ...s.live, 'editor.softWrap': true };
    s.applied(); // the file changed again outside pome
    expect(value()).toBe('true');
  });

  it('unsaved settings.json: saved first, or shown', async () => {
    const unsaved = { save: vi.fn(() => Promise.resolve(true)), show: vi.fn() };
    await start(unsaved);
    expect(rows()).toHaveLength(2);
    await press('Enter');
    expect(unsaved.save).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(keys.length);
    await press('Escape');

    const s = await start(unsaved);
    await press('ArrowDown');
    await press('Enter');
    expect(unsaved.show).toHaveBeenCalledTimes(1);
    expect([s.done, field()]).toEqual([true, null]);
    expect(unsaved.save).toHaveBeenCalledTimes(1);
  });
});
