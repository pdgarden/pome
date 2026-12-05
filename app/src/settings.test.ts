import { describe, expect, it } from 'vitest';
import { initialView, problemsMessage, resolveDefaultView } from './settings';

describe('settings', () => {
  it('resolves the auto default view by window width (§6)', () => {
    expect(resolveDefaultView('auto', 1100)).toBe('split');
    expect(resolveDefaultView('auto', 1099)).toBe('editor');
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
});
