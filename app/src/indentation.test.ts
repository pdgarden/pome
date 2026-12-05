import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  convertIndentation,
  detectIndentation,
  indentationLabel,
  resolveIndentation,
} from './indentation';

const SETTINGS = { insertSpaces: true, tabSize: 2, detectIndentation: true };

describe('detectIndentation', () => {
  it('spaces by 2 and by 4', () => {
    expect(detectIndentation('- a\n  - b\n    - c\n  - d\n- e\n  - f\n')).toEqual({
      insertSpaces: true,
      size: 2,
    });
    expect(detectIndentation('a\n    b\n        c\n    d\n    e\nf\n    g\n')).toEqual({
      insertSpaces: true,
      size: 4,
    });
  });

  it('tabs', () => {
    expect(detectIndentation('- a\n\t- b\n\t\t- c\n\t- d\n')).toEqual({
      insertSpaces: false,
      size: 0,
    });
  });

  it('mixed: the majority wins', () => {
    expect(detectIndentation('a\n\tb\n  c\n  d\n  e\n')?.insertSpaces).toBe(true);
    expect(detectIndentation('a\n\tb\n\tc\n\td\n  e\n')?.insertSpaces).toBe(false);
  });

  it('too few indented lines, fenced code skipped', () => {
    expect(detectIndentation('# Title\n\ntext\n  one\n')).toBeNull();
    expect(detectIndentation('')).toBeNull();
    expect(
      detectIndentation('```py\ndef f():\n    a\n    b\n        c\n```\n- x\n  - y\n'),
    ).toBeNull();
  });
});

describe('resolveIndentation', () => {
  it('.editorconfig > detected > settings', () => {
    const tabs = { insertSpaces: false, size: 0 };
    expect(resolveIndentation(null, null, SETTINGS)).toEqual({ insertSpaces: true, size: 2 });
    expect(resolveIndentation(null, tabs, SETTINGS)).toEqual({ insertSpaces: false, size: 2 });
    expect(resolveIndentation(null, { insertSpaces: true, size: 4 }, SETTINGS)).toEqual({
      insertSpaces: true,
      size: 4,
    });
    expect(
      resolveIndentation({ indentSize: 4 }, { insertSpaces: true, size: 2 }, SETTINGS),
    ).toEqual({ insertSpaces: true, size: 4 });
    expect(resolveIndentation({ insertSpaces: false, tabWidth: 8 }, null, SETTINGS)).toEqual({
      insertSpaces: false,
      size: 8,
    });
  });

  it('detection off: the settings', () => {
    const s = { ...SETTINGS, detectIndentation: false, tabSize: 3 };
    expect(resolveIndentation(null, { insertSpaces: false, size: 0 }, s)).toEqual({
      insertSpaces: true,
      size: 3,
    });
  });

  it('label', () => {
    expect(indentationLabel({ insertSpaces: true, size: 2 })).toBe('Spaces: 2');
    expect(indentationLabel({ insertSpaces: false, size: 4 })).toBe('Tab Size: 4');
  });
});

describe('convertIndentation', () => {
  it('tabs ↔ spaces, columns kept', () => {
    const s = EditorState.create({
      doc: '- a\n\t- b\n\t\t- c\n\n  x',
      extensions: EditorState.tabSize.of(2),
    });
    const spaces = convertIndentation(s, { insertSpaces: true, size: 2 }).apply(s.doc);
    expect(spaces.toString()).toBe('- a\n  - b\n    - c\n\n  x');
    const s2 = EditorState.create({ doc: spaces.toString() });
    expect(convertIndentation(s2, { insertSpaces: false, size: 4 }).apply(s2.doc).toString()).toBe(
      '- a\n  - b\n\t- c\n\n  x',
    );
  });
});
