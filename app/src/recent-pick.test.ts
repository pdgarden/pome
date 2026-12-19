import { expect, it } from 'vitest';
import { tilde } from './recent-pick';

it('home as ~', () => {
  expect(tilde('/Users/me/x/a.md', '/Users/me')).toBe('~/x/a.md');
  expect(tilde('/Users/me', '/Users/me/')).toBe('~');
  expect(tilde('/Users/meow/a.md', '/Users/me')).toBe('/Users/meow/a.md');
  expect(tilde('/opt/a.md', '')).toBe('/opt/a.md');
});
