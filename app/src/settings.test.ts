import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CommandRegistry } from './commands';
import {
  displayHint,
  displayOn,
  initialView,
  problemsMessage,
  resolveDefaultView,
  toggledDisplay,
  type DisplayToggle,
  type Settings,
} from './settings';

describe('settings', () => {
  it('resolves the auto default view by window width (§6)', () => {
    expect(resolveDefaultView('auto', 1100)).toBe('split');
    expect(resolveDefaultView('auto', 1099)).toBe('editor');
    expect(resolveDefaultView('auto', 1099, true)).toBe('rich');
    expect(resolveDefaultView('preview', 500)).toBe('preview');
  });

  it('summarizes problems in one toast', () => {
    expect(problemsMessage({ warnings: [], error: null })).toBeNull();
    expect(problemsMessage({ warnings: ['a'], error: null })).toBe('settings.json: a');
    expect(problemsMessage({ warnings: ['a', 'b', 'c'], error: null })).toBe(
      'settings.json: a (and 2 more)',
    );
    expect(problemsMessage({ warnings: ['a'], error: 'broken' })).toBe('broken');
  });
});

describe('display toggles (§11)', () => {
  const s = (key: DisplayToggle, value: unknown): Settings => ({ [key]: value }) as never;

  it('flip a boolean, and back', () => {
    for (const key of [
      'editor.softWrap',
      'editor.lineNumbers',
      'editor.headingSizes',
      'rich.revealAll',
    ] as const) {
      expect(toggledDisplay(s(key, false), key)).toBe(true);
      expect(toggledDisplay(s(key, true), key)).toBe(false);
    }
  });

  it('whitespace: all ↔ trailing, from the others to all', () => {
    const key = 'editor.renderWhitespace';
    const next = (v: string): unknown => toggledDisplay(s(key, v), key);
    expect(['trailing', 'all', 'none', 'boundary'].map(next)).toEqual([
      'all',
      'trailing',
      'all',
      'all',
    ]);
    expect(displayOn(s(key, 'all'), key)).toBe(true);
    expect(displayOn(s(key, 'boundary'), key)).toBe(false);
  });

  it('the hint says where a toggle shows when this view does not', () => {
    const lines = s('editor.lineNumbers', true);
    expect(displayHint(lines, 'editor.lineNumbers', 'split')).toBe('Line numbers: on');
    expect(displayHint(lines, 'editor.lineNumbers', 'rich')).toBe(
      'Line numbers: on (in the Editor)',
    );
    const reveal = s('rich.revealAll', false);
    expect(displayHint(reveal, 'rich.revealAll', 'rich')).toBe('All markers: off');
    expect(displayHint(reveal, 'rich.revealAll', 'editor')).toBe('All markers: off (in Rich)');
    const ws = s('editor.renderWhitespace', 'all');
    expect(displayHint(ws, 'editor.renderWhitespace', 'editor')).toBe('Whitespace: all');
  });

  it('Reveal All Markers needs Rich on', () => {
    const main = readFileSync(resolve(import.meta.dirname, 'main.ts'), 'utf8');
    const when = /'rich\.toggleRevealAll',\s*'[^']*',\s*\(\) => [^\n]*,\s*'([^']*)'/.exec(
      main,
    )?.[1];
    let richEnabled = false;
    const registry = new CommandRegistry(() => ({ richEnabled }));
    registry.register({ id: 'rich.toggleRevealAll', title: '', run: () => undefined, when });
    expect(registry.isEnabled('rich.toggleRevealAll')).toBe(false);
    richEnabled = true;
    expect(registry.isEnabled('rich.toggleRevealAll')).toBe(true);
  });
});

describe('initialView', () => {
  const base = { cli: null, json: false, setting: 'auto' as const, windowWidth: 1200 };
  it('--view > followed link > remembered > JSON > defaultView (§6)', () => {
    expect(initialView({ ...base, cli: 'editor', link: 'preview', remembered: 'split' })).toBe(
      'editor',
    );
    expect(initialView({ ...base, link: 'preview', remembered: 'editor' })).toBe('preview');
    expect(initialView({ ...base, remembered: 'editor' })).toBe('editor');
    expect(initialView({ ...base, json: true })).toBe('editor');
    expect(initialView(base)).toBe('split');
    expect(initialView({ ...base, setting: 'preview' })).toBe('preview');
  });

  it('Rich only with rich.enabled, never for JSON (RICH_SPEC §3)', () => {
    const on = { ...base, richEnabled: true };
    expect(initialView({ ...base, cli: 'rich' })).toBe('editor');
    expect(initialView({ ...base, remembered: 'rich' })).toBe('editor');
    expect(initialView({ ...base, setting: 'rich' })).toBe('editor');
    expect(initialView({ ...on, cli: 'rich' })).toBe('rich');
    expect(initialView({ ...on, remembered: 'rich' })).toBe('rich');
    expect(initialView({ ...on, setting: 'rich' })).toBe('rich');
    expect(initialView({ ...on, json: true, remembered: 'rich' })).toBe('editor');
    // `auto` picks Rich instead of Editor on a narrow window (gate G1).
    expect(initialView({ ...on, windowWidth: 800 })).toBe('rich');
    expect(initialView({ ...base, windowWidth: 800 })).toBe('editor');
    expect(initialView({ ...on, setting: 'rich', json: true })).toBe('editor');
    expect(resolveDefaultView('rich', 500)).toBe('editor');
    expect(resolveDefaultView('rich', 500, true)).toBe('rich');
  });
});
