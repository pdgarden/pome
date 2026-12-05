import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { encodingLabel, normalizeEol, offsetAt, sameFormat, windowTitle } from './document';

describe('windowTitle', () => {
  it('shows file and parent folder', () => {
    expect(windowTitle('/Users/me/notes/todo.md', false)).toBe('todo.md — notes');
    expect(windowTitle('C:\\docs\\a.md', false)).toBe('a.md — docs');
  });

  it('marks dirty documents', () => {
    expect(windowTitle('/x/a.md', true)).toBe('● a.md — x');
    expect(windowTitle(null, true)).toBe('● Untitled');
  });

  it('handles files at the root', () => {
    expect(windowTitle('/a.md', false)).toBe('a.md');
  });
});

describe('offsetAt', () => {
  const doc = Text.of(['# title', '', 'hello world']);

  it('maps 1-based line and column', () => {
    expect(offsetAt(doc, 3, 7)).toBe(doc.line(3).from + 6);
    expect(offsetAt(doc, 3, null)).toBe(doc.line(3).from);
  });

  it('clamps out-of-range positions', () => {
    expect(offsetAt(doc, 99, 1)).toBe(doc.line(3).from);
    expect(offsetAt(doc, 1, 99)).toBe(doc.line(1).to);
    expect(offsetAt(doc, 0, 0)).toBe(0);
    expect(offsetAt(doc, null, 5)).toBe(0);
  });
});

describe('file format helpers', () => {
  it('encoding labels', () => {
    expect(encodingLabel({ encoding: 'UTF-8', bom: false })).toBe('UTF-8');
    expect(encodingLabel({ encoding: 'UTF-8', bom: true })).toBe('UTF-8 with BOM');
    expect(encodingLabel({ encoding: 'UTF-16LE', bom: true })).toBe('UTF-16 LE');
    expect(encodingLabel({ encoding: 'windows-1252', bom: false })).toBe('Windows 1252');
  });

  it('normalizes line endings like CodeMirror', () => {
    expect(normalizeEol('a\r\nb\rc\n')).toBe('a\nb\nc\n');
  });

  it('same format', () => {
    const f = { encoding: 'UTF-8', bom: false, eol: '\n' } as const;
    expect(sameFormat(f, { ...f })).toBe(true);
    expect(sameFormat(f, { ...f, eol: '\r\n' })).toBe(false);
  });
});
