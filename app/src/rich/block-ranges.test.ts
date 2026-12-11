/**
 * Lezer (the editor's tree) vs comrak (the render) top-level block line ranges
 * (step 32, Rich §14). Rich draws inline and line-prefix blocks from Lezer
 * and complex blocks from the render (Rich §2), so where the two disagree a
 * complex block must be keyed on the render's ranges. The render's ranges come
 * from `crates/pome-render/tests/blocks/ranges.json` (kept current by the Rust
 * test `block_ranges`).
 */
import { readFileSync } from 'node:fs';
import { markdownLanguage } from '@codemirror/lang-markdown';
import type { MarkdownParser } from '@lezer/markdown';
import { describe, expect, it } from 'vitest';
import { frontMatter } from '../front-matter';

type Range = [number, number, string];

const parser = (markdownLanguage.parser as MarkdownParser).configure([frontMatter]);

function lezerBlocks(text: string): Range[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lineOf = (pos: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if ((starts[m] ?? 0) <= pos) lo = m;
      else hi = m - 1;
    }
    return lo + 1;
  };
  const out: Range[] = [];
  const c = parser.parse(text).topNode.cursor();
  if (c.firstChild())
    do {
      let to = c.to;
      while (to > c.from && text[to - 1] === '\n') to--;
      out.push([lineOf(c.from), lineOf(Math.max(c.from, to - 1)), c.name]);
    } while (c.nextSibling());
  return out;
}

/**
 * Render blocks Lezer doesn't have, by construct: an HTML block wrapping
 * markdown (`<details>` … `</details>`: comrak's HTML blocks + paragraphs,
 * one element after sanitizing), `$$` display math (no Lezer math), the
 * footnote section (definitions gathered at the end). And a paragraph
 * whose next line opens `$$`: comrak ends it there (`p` + `div.math`), Lezer
 * keeps one paragraph.
 */
const EXPECTED: Record<string, Record<string, number>> = {
  'crates/pome-render/tests/blocks/edge-cases.md': { p: 1, 'div.math': 1 },
  'crates/pome-render/tests/corpus/05-math.md': { 'div.math': 1 },
  'crates/pome-render/tests/corpus/06-footnotes.md': { 'section.footnotes': 1 },
  'crates/pome-render/tests/corpus/13-details-html.md': { details: 1 },
  'crates/pome-render/tests/corpus/90-readme-mdv.md': { details: 1 },
  'crates/pome-render/tests/corpus/91-readme-github.md': { details: 1 },
  'bench/docs/mixed-2000.md': { details: 54, 'section.footnotes': 1 },
};

const ranges = JSON.parse(
  readFileSync('crates/pome-render/tests/blocks/ranges.json', 'utf8'),
) as Record<string, Range[]>;

describe('Lezer and comrak top-level block ranges (Rich §14)', () => {
  it('covers the corpus, the edge cases and the 2 000-line docs', () => {
    expect(Object.keys(ranges).length).toBeGreaterThanOrEqual(22);
  });

  for (const [path, render] of Object.entries(ranges)) {
    it(path, () => {
      const source = readFileSync(path, 'utf8');
      const text = source.split('\n');
      const lezer = lezerBlocks(source);
      // Footnote definitions (no Lezer node): their own section in the render,
      // nothing when unused.
      const footnoteDef = (b: Range): boolean =>
        b[2] === 'Paragraph' && /^\[\^[^\]]+\]:/.test(text[b[0] - 1] ?? '');
      const key = (b: Range): string => `${b[0]}-${b[1]}`;
      const lezerKeys = new Set(lezer.map(key));
      const renderKeys = new Set(render.map(key));
      const onlyRender = render.filter((b) => !lezerKeys.has(key(b)));
      const counts: Record<string, number> = {};
      for (const b of onlyRender) counts[b[2]] = (counts[b[2]] ?? 0) + 1;
      expect(counts).toEqual(EXPECTED[path] ?? {});
      // Every Lezer-only block lies inside one of those render blocks, or is
      // removed by the sanitizer (HTML comments, `<script>`…), or renders
      // nothing (link reference definitions).
      for (const b of lezer) {
        if (renderKeys.has(key(b))) continue;
        if (b[2] === 'LinkReference' || b[2] === 'CommentBlock' || b[2] === 'HTMLBlock') continue;
        if (footnoteDef(b)) continue;
        const inside = onlyRender.some((r) => r[0] <= b[0] && b[1] <= r[1]);
        const mathAfter = onlyRender.some(
          (r) => r[2] === 'div.math' && b[0] <= r[0] && r[1] <= b[1],
        );
        expect(inside || mathAfter, `${path}: Lezer ${b.join(' ')}`).toBe(true);
      }
    });
  }
});
