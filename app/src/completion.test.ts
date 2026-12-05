import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { describe, expect, it } from 'vitest';
import { triggerAt, type CompletionHost } from './completion';
import { complete, fenceLanguages, footnoteIds } from './md-complete';
import { st } from './test-state';

const at = (s: string, explicit = false): ReturnType<typeof triggerAt> => {
  const state = st(s);
  return triggerAt(state, state.selection.main.head, explicit);
};

describe('completion triggers (§5.3)', () => {
  it('heading anchors after ](#', () => {
    expect(at('[x](#¦')).toEqual({ kind: 'anchor', from: 5, query: '' });
    expect(at('[x](#int¦')).toEqual({ kind: 'anchor', from: 5, query: 'int' });
  });

  it('paths after ]( and ![](, with folders', () => {
    expect(at('[x](¦')).toMatchObject({ kind: 'path', dir: '', query: '', image: false });
    expect(at('![](images/sh¦')).toMatchObject({
      kind: 'path',
      dir: 'images/',
      query: 'sh',
      image: true,
      from: 11,
    });
  });

  it('headings of another file after file.md#', () => {
    expect(at('[x](../other.md#se¦')).toMatchObject({
      kind: 'fileAnchor',
      file: '../other.md',
      query: 'se',
    });
  });

  it('footnote ids after [^', () => {
    expect(at('text[^no¦')).toMatchObject({ kind: 'footnote', query: 'no' });
  });

  it('languages at an opening fence only, once a letter is typed', () => {
    expect(at('```py¦')).toMatchObject({ kind: 'fence', query: 'py', from: 3 });
    expect(at('```¦')).toBeNull();
    expect(at('```¦', true)).toMatchObject({ kind: 'fence', query: '' });
    // A closing fence.
    expect(at('```\ncode\n```py¦')).toBeNull();
  });

  it('nothing in code or plain text', () => {
    expect(at('`[x](¦`')).toBeNull();
    expect(at('```\n[x](#¦\n```')).toBeNull();
    expect(at('plain¦')).toBeNull();
  });
});

describe('completion sources', () => {
  const host: CompletionHost = {
    headings: () =>
      Promise.resolve([
        { level: 1, text: 'Intro', id: 'intro', line: 1 },
        { level: 2, text: 'Set up', id: 'set-up', line: 3 },
      ]),
    listDir: (rel) =>
      Promise.resolve(
        rel === 'images/'
          ? [{ name: 'a b.png', dir: false }]
          : [
              { name: 'images', dir: true },
              { name: 'notes.md', dir: false },
              { name: 'shot.png', dir: false },
            ],
      ),
    fileHeadings: () => Promise.resolve([{ level: 1, text: 'Other', id: 'other', line: 1 }]),
  };

  async function run(s: string): Promise<CompletionResult | null> {
    const state = st(s);
    const pos = state.selection.main.head;
    const t = triggerAt(state, pos, true);
    if (!t) return null;
    return complete(new CompletionContext(state, pos, true), t, host);
  }

  it('anchors: slug with the title', async () => {
    const r = await run('[x](#¦');
    expect(r?.options.map((o) => [o.label, o.detail])).toEqual([
      ['intro', 'Intro'],
      ['set-up', 'Set up'],
    ]);
  });

  it('paths: images first after ![, names encoded on insert', async () => {
    const r = await run('![](¦');
    const sorted = [...(r?.options ?? [])].sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0));
    expect(sorted.map((o) => o.label)).toEqual(['shot.png', 'images/', 'notes.md']);
    const sub = await run('![](images/¦');
    expect(sub?.options[0]?.apply).toBe('a%20b.png');
    expect(sub?.from).toBe(11);
  });

  it('footnotes defined in the document', async () => {
    expect(footnoteIds(st('a[^1]\n\n[^1]: one\n[^note]: two\n  [^x]: three'))).toEqual([
      '1',
      'note',
      'x',
    ]);
    const r = await run('a[^¦\n\n[^n]: x');
    expect(r?.options.map((o) => o.label)).toEqual(['n']);
  });

  it('fence languages: highlight.js languages and aliases, mermaid, math', () => {
    const labels = fenceLanguages().map((o) => o.label);
    for (const l of ['mermaid', 'math', 'python', 'py', 'rust', 'ts', 'bash'])
      expect(labels, l).toContain(l);
  });

  it('another file’s headings', async () => {
    const r = await run('[x](other.md#¦');
    expect(r?.options.map((o) => o.label)).toEqual(['other']);
  });
});
