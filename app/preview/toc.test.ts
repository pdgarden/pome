// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Block, Heading } from '../src/bridge';
import { DEFAULT_PREFS, Page } from './page';
import { tocTree, type TocNode } from '../src/toc-tree';
import { activeIndex, Toc, tocSignature } from './toc';

const h = (level: number, id: string, line = 1): Heading => ({ level, id, text: id, line });
const shape = (nodes: TocNode<Heading>[]): unknown[] =>
  nodes.map((n) => (n.children.length ? [n.heading.id, shape(n.children)] : n.heading.id));

describe('TOC build (RENDERING_SPEC §6)', () => {
  it('nests h1–h3, ignores h4–h6, a skipped level nests one step', () => {
    const tree = tocTree([
      h(1, 'a'),
      h(2, 'a1'),
      h(4, 'deep'),
      h(3, 'a1x'),
      h(2, 'a2'),
      h(1, 'b'),
      h(3, 'b-skip'),
      h(5, 'deeper'),
    ]);
    expect(shape(tree)).toEqual([
      ['a', [['a1', ['a1x']], 'a2']],
      ['b', ['b-skip']],
    ]);
  });

  it('a document starting below h1 keeps its order', () => {
    expect(shape(tocTree([h(2, 'x'), h(3, 'y'), h(1, 'z')]))).toEqual([['x', ['y']], 'z']);
  });

  it('signature ignores lines and h4+, sees text / level / id', () => {
    const base = [h(1, 'a', 1), h(2, 'b', 5), h(4, 'c', 9)];
    expect(tocSignature([h(1, 'a', 3), h(2, 'b', 8)])).toBe(tocSignature(base));
    expect(tocSignature([h(1, 'a'), h(3, 'b')])).not.toBe(tocSignature(base));
    expect(tocSignature([h(1, 'a'), { ...h(2, 'b'), text: 'B' }])).not.toBe(tocSignature(base));
  });
});

describe('active section', () => {
  it('last heading at most 80 px from the top, first one when none is', () => {
    const tops = [-500, -20, 80, 81, 900];
    expect(activeIndex(tops.length, (i) => tops[i] ?? 0)).toBe(2);
    expect(activeIndex(3, (i) => [100, 200, 300][i] ?? 0)).toBe(0);
    expect(activeIndex(3, (i) => [-300, -200, -100][i] ?? 0)).toBe(2);
    expect(activeIndex(0, () => 0)).toBe(-1);
  });
});

describe('Toc feature', () => {
  const block = (id: string, line: number): Block => ({
    key: id,
    line,
    end: line,
    html: `<h2 id="${id}">${id}</h2>`,
  });
  const resources = { dir: null, file: null, url: (p: string) => p };

  it('rebuilds only when the heading list changed; hidden without headings', () => {
    document.body.innerHTML = '<article id="content" class="markdown-body"></article>';
    const article = document.getElementById('content') as HTMLElement;
    const toc = new Toc(document);
    const page = new Page(article, { toast: () => undefined, app: () => undefined }).use(toc);
    expect(article.previousElementSibling).toBe(toc.nav);

    page.show([block('a', 1)], resources, { headings: [h(2, 'a', 1)] });
    expect(toc.builds).toBe(1);
    expect(toc.nav.hidden).toBe(false);
    expect([...toc.nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#a']);

    // Same headings, other lines: no rebuild.
    page.show([block('p', 1), block('a', 3)], resources, { headings: [h(2, 'a', 3)] });
    expect(toc.builds).toBe(1);

    page.show([block('a', 1), block('b', 2)], resources, {
      headings: [h(2, 'a', 1), h(2, 'b', 2)],
    });
    expect(toc.builds).toBe(2);
    expect(toc.nav.querySelectorAll('li')).toHaveLength(2);

    page.show([], resources, { headings: [] });
    expect(toc.nav.hidden).toBe(true);
  });

  it('`preview.toc` off sets no-toc', () => {
    document.body.innerHTML = '<article id="content"></article>';
    const article = document.getElementById('content') as HTMLElement;
    const page = new Page(article, { toast: () => undefined, app: () => undefined }).use(
      new Toc(document),
    );
    page.setPrefs({ ...DEFAULT_PREFS, toc: false, justify: false });
    expect(document.documentElement.classList.contains('no-toc')).toBe(true);
    page.setPrefs({ ...DEFAULT_PREFS, toc: true, justify: false });
    expect(document.documentElement.classList.contains('no-toc')).toBe(false);
  });
});
