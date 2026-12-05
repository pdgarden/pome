import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { onSaveChanges, type OnSaveOptions } from './on-save';

function run(text: string, o: Partial<OnSaveOptions>): string {
  const doc = Text.of(text.split('\n'));
  const opts = { ensureFinalNewline: false, trimTrailingWhitespace: false, ...o };
  let out = '';
  let pos = 0;
  const s = doc.toString();
  for (const c of onSaveChanges(doc, opts)) {
    out += s.slice(pos, c.from) + c.insert;
    pos = c.to;
  }
  return out + s.slice(pos);
}

describe('onSaveChanges', () => {
  it('final newline added once, not to an empty file', () => {
    expect(run('a', { ensureFinalNewline: true })).toBe('a\n');
    expect(run('a\n', { ensureFinalNewline: true })).toBe('a\n');
    expect(run('', { ensureFinalNewline: true })).toBe('');
  });

  it('nothing changes with both options off', () => {
    expect(run('a  \nb \t', {})).toBe('a  \nb \t');
  });

  it('trim keeps a run of 2+ spaces after text (hard break)', () => {
    const o = { trimTrailingWhitespace: true };
    expect(run('hard  \nbreak   \none \ntab\t\n  \t\nend', o)).toBe(
      'hard  \nbreak   \none\ntab\n\nend',
    );
    expect(run('spaces only    \n    \n', o)).toBe('spaces only    \n\n');
  });

  it('trim and final newline together', () => {
    const o = { trimTrailingWhitespace: true, ensureFinalNewline: true };
    expect(run('a \nb\t', o)).toBe('a\nb\n');
    expect(run('a\n   ', o)).toBe('a\n');
  });
});
