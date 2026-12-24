// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { recentPick, recentRows, type RecentFolder } from './recent-pick';

const folders: RecentFolder[] = [
  { path: '/Users/me/work/pome', tabs: 3 },
  { path: '/opt', tabs: 1 },
  { path: '/Users/me/empty', tabs: 0 },
];
const home = '/Users/me';

const open = () => recentPick(folders, { home, mac: true, restoreFocus: vi.fn<() => void>() });
const field = () => document.querySelector('.quick-pick input') as HTMLInputElement;
const press = (key: string, metaKey = false) =>
  field().dispatchEvent(new KeyboardEvent('keydown', { key, metaKey, bubbles: true }));

afterEach(() => document.body.replaceChildren());

it('the folders, where each is, its tabs', () => {
  expect(recentRows(folders, home).map((r) => [r.label, r.description, r.tag])).toEqual([
    ['pome', '~/work', '3 tabs'],
    ['opt', '/', '1 tab'],
    ['empty', '~', undefined],
  ]);
});

it.each([false, true])('the last closed is selected; Enter opens it, with Mod: %s', async (mod) => {
  const picked = open();
  press('Enter', mod);
  expect(await picked).toBe('/Users/me/work/pome');
});

it('typing filters on the name and the place', async () => {
  const picked = open();
  field().value = 'work';
  field().dispatchEvent(new Event('input'));
  const labels = [...document.querySelectorAll('[role=option] .label')].map((e) => e.textContent);
  expect(labels).toEqual(['pome']);
  press('Escape');
  expect(await picked).toBeUndefined();
});
