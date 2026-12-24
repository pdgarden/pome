// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PREVIEW_DELAY_MS, pickTheme, themeRows } from './theme-pick';
import { THEMES, type ThemeName } from './theme';

let saved: ThemeName;
let shown: ThemeName[];

const open = () =>
  pickTheme({
    saved: () => saved,
    show: (t) => shown.push(t),
    restoreFocus: vi.fn<() => void>(),
    mac: true,
  });
const field = () => document.querySelector('.quick-pick input') as HTMLInputElement;
const press = (key: string) =>
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const type = (query: string) => {
  field().value = query;
  field().dispatchEvent(new Event('input'));
};
const rest = () => vi.advanceTimersByTime(PREVIEW_DELAY_MS);
const labels = () =>
  [...document.querySelectorAll('[role=option] .label')].map((e) => e.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  saved = 'github-light';
  shown = [];
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('every theme once, by side', () => {
  const rows = themeRows();
  expect(rows.map((r) => r.value).sort()).toEqual([...THEMES].sort());
  expect([...new Set(rows.map((r) => r.section))]).toEqual(['System', 'Light', 'Dark']);
  expect(rows.find((r) => r.value === 'catppuccin-latte')?.section).toBe('Light');
  expect(rows.find((r) => r.value === 'catppuccin-mocha')?.section).toBe('Dark');
});

it('moving shows the theme, Enter returns it', async () => {
  const picked = open();
  rest();
  press('ArrowDown');
  rest();
  expect(shown.at(-1)).toBe('solarized-light');
  press('Enter');
  expect(await picked).toBe('solarized-light');
  expect(shown.at(-1)).toBe('solarized-light');
});

it('a held arrow key shows only the last theme', () => {
  void open();
  rest();
  shown = [];
  for (let i = 0; i < 4; i++) press('ArrowDown');
  expect(shown).toEqual([]);
  rest();
  expect(shown).toEqual(['gruvbox-light']);
});

it('Esc brings the saved theme back, even before the preview was shown', async () => {
  const picked = open();
  press('ArrowDown');
  rest();
  press('ArrowDown');
  press('Escape');
  expect(await picked).toBeUndefined();
  expect(shown.at(-1)).toBe('github-light');
  const n = shown.length;
  rest();
  expect(shown).toHaveLength(n);
});

it('losing the focus brings the saved theme back', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const picked = open();
  press('ArrowDown');
  rest();
  field().dispatchEvent(new FocusEvent('blur'));
  expect(await picked).toBeUndefined();
  expect(shown.at(-1)).toBe('github-light');
});

it('a setting changed on disk meanwhile wins over Esc', async () => {
  const picked = open();
  press('ArrowDown');
  rest();
  saved = 'flexoki-dark';
  press('Escape');
  expect(await picked).toBeUndefined();
  expect(shown.at(-1)).toBe('flexoki-dark');
});

it('Enter on the saved theme: nothing to write', async () => {
  const picked = open();
  press('Enter');
  expect(await picked).toBeUndefined();
  expect(shown.at(-1)).toBe('github-light');
});

it('typing filters, a side finds the names that do not say it; no match: the saved theme', () => {
  void open();
  type('dark');
  expect(labels()).toContain('Catppuccin Mocha');
  expect(labels()).not.toContain('Gruvbox Light');
  rest();
  type('zzz');
  rest();
  expect(shown.at(-1)).toBe('github-light');
});
