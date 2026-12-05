import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './editor';
import { FENCE_LANGUAGES, fenceLanguage } from './fence-languages';
import { frontMatterLength } from './front-matter';

/** Node names at every position, embedded (mounted) languages included. */
function names(text: string): Set<string> {
  const s = EditorState.create({ doc: text, extensions: markdownSupport() });
  ensureSyntaxTree(s, s.doc.length, 5000);
  const tree = syntaxTree(s);
  const out = new Set<string>();
  for (let pos = 0; pos <= s.doc.length; pos++)
    for (
      let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
      n;
      n = n.parent
    )
      out.add(n.name);
  return out;
}

describe('fenced code languages', () => {
  it('a document without fences loads no grammar', () => {
    names('# Title\n\ntext\n\n    indented code\n');
    expect(FENCE_LANGUAGES.filter((l) => l.support)).toEqual([]);
  });

  it('names and aliases, any case, info string words after the name ignored', () => {
    expect(fenceLanguage('js')?.name).toBe('JavaScript');
    expect(fenceLanguage('TSX')?.name).toBe('TypeScript');
    expect(fenceLanguage('rust title="x"')?.name).toBe('Rust');
    expect(fenceLanguage('sh')?.name).toBe('Shell');
    expect(fenceLanguage('c++')?.name).toBe('C++');
    expect(fenceLanguage('mermaid')?.name).toBe('Mermaid');
    expect(fenceLanguage('nope')).toBeNull();
  });

  it('a fence is parsed in its language once the grammar is loaded', async () => {
    const doc = '```js\nconst a = 1;\n```\n';
    expect(names(doc).has('VariableDefinition')).toBe(false);
    await fenceLanguage('js')?.load();
    expect(names(doc).has('VariableDefinition')).toBe(true);
  });

  it('legacy modes and mermaid load', async () => {
    for (const n of ['bash', 'toml', 'mermaid', 'kotlin', 'diff']) {
      const support = await fenceLanguage(n)?.load();
      expect(support?.language.name, n).toBeTruthy();
    }
  });
});

describe('front matter', () => {
  it('the renderer rule: --- / +++ on the first line, closed', () => {
    expect(frontMatterLength('---\na: 1\n---\nbody')).toBe(12);
    expect(frontMatterLength('---\na: 1\n...\n')).toBe(12);
    expect(frontMatterLength('+++\na = 1\n+++')).toBe(13);
    expect(frontMatterLength('---\n---\n')).toBe(7);
    expect(frontMatterLength('---\na: 1\n')).toBe(-1);
    expect(frontMatterLength('+++\na = 1\n---\n')).toBe(-1);
    expect(frontMatterLength('text\n---\n')).toBe(-1);
    expect(frontMatterLength('----\n---\n')).toBe(-1);
  });

  it('parsed as a block, its content as YAML / TOML once loaded', async () => {
    const yaml = '---\ntitle: Hello\n---\n\n# Heading\n';
    const before = names(yaml);
    expect(before.has('FrontMatter')).toBe(true);
    expect(before.has('SetextHeading2')).toBe(false);
    expect(before.has('ATXHeading1')).toBe(true);
    await fenceLanguage('yaml')?.load();
    expect(names(yaml).has('Pair')).toBe(true);
    await fenceLanguage('toml')?.load();
    const toml = EditorState.create({
      doc: '+++\ntitle = "x"\n+++\n',
      extensions: markdownSupport(),
    });
    ensureSyntaxTree(toml, toml.doc.length, 5000);
    // The content is the TOML mode's tree, mounted over the markdown node.
    const inner = syntaxTree(toml).resolveInner(5, 1);
    expect(inner.name).not.toMatch(/FrontMatter|Paragraph|Document/);
    // Not closed: a thematic break and a paragraph.
    expect(names('---\ntitle: x\n').has('FrontMatter')).toBe(false);
  });
});
