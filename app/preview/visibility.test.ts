// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Lru } from '../src/lru';
import { Highlighter, type Engine } from './highlight';
import { Page } from './page';
import { blockAt, blockOfLine, type BlockPosition } from './positions';
import { nearFirst } from './visibility';

const resources = { dir: null, file: null, url: (p: string) => p };

describe('nearFirst', () => {
  it('puts near items first, each group in order', () => {
    expect(nearFirst([1, 2, 3, 4, 5, 6], (n) => n % 3 === 0)).toEqual([3, 6, 1, 2, 4, 5]);
    const same = [1, 2];
    expect(nearFirst(same, () => true)).toBe(same);
  });
});

describe('Highlighter queue by visibility', () => {
  it('highlights blocks near the viewport first', async () => {
    const order: string[] = [];
    const engine: Engine = {
      prepare: () => Promise.resolve(true),
      highlight: (code) => {
        order.push(code);
        return code;
      },
    };
    let t = 0;
    const jobs: (() => void)[] = [];
    const h = new Highlighter({
      engine,
      later: (f) => jobs.push(f),
      now: () => t,
      near: (el) => el.textContent === 'c' || el.textContent === 'e',
    });
    for (const text of ['a', 'b', 'c', 'd', 'e']) {
      const code = document.createElement('code');
      code.dataset.lang = 'js';
      code.textContent = text;
      document.body.append(code);
      h.add(code);
    }
    for (let i = 0; i < 10 && (jobs.length || h.pending); i++) {
      jobs.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
      t += 1;
    }
    expect(order).toEqual(['c', 'e', 'a', 'b', 'd']);
  });

  it('uses the cache it is given (a reloaded iframe finds it warm)', () => {
    const cache = new Lru<string>(10);
    cache.set('rust\u0000fn x() {}', '<b>fn</b> x() {}');
    const h = new Highlighter({
      engine: { prepare: () => Promise.resolve(true), highlight: () => null },
      later: () => undefined,
      cache,
    });
    const code = document.createElement('code');
    code.dataset.lang = 'rust';
    code.textContent = 'fn x() {}';
    h.add(code);
    expect(code.classList.contains('hljs')).toBe(true);
    expect(cache.hits).toBe(1);
  });
});

describe('Lru', () => {
  it('is bounded by count and by total length', () => {
    const l = new Lru<string>(10, 12);
    l.set('a', 'xxxxx'); // 6
    l.set('b', 'xxxxx'); // 12
    expect(l.length).toBe(2);
    l.set('c', 'xx'); // 15 > 12: drops a
    expect(l.get('a')).toBeUndefined();
    expect(l.weight).toBe(9);
    l.set('b', 'x'); // replaced
    expect(l.weight).toBe(5);
  });
});

describe('position table', () => {
  const t: BlockPosition[] = [
    { el: null as unknown as Element, top: 0, height: 100, line: 1, end: 3 },
    { el: null as unknown as Element, top: 100, height: 50, line: 5, end: 5 },
    { el: null as unknown as Element, top: 150, height: 200, line: 7, end: 20 },
  ];

  it('finds the block at a page position', () => {
    expect(blockAt(t, 0)).toBe(0);
    expect(blockAt(t, 99)).toBe(0);
    expect(blockAt(t, 100)).toBe(1);
    expect(blockAt(t, 1000)).toBe(2);
    expect(blockAt([], 0)).toBe(-1);
  });

  it('finds the block of a source line', () => {
    expect(blockOfLine(t, 0)).toBe(-1);
    expect(blockOfLine(t, 1)).toBe(0);
    expect(blockOfLine(t, 4)).toBe(0);
    expect(blockOfLine(t, 6)).toBe(1);
    expect(blockOfLine(t, 50)).toBe(2);
  });

  it('is rebuilt only after the layout changed', () => {
    const article = document.createElement('article');
    document.body.append(article);
    const page = new Page(article, { toast: () => undefined, app: () => undefined });
    page.show(
      [
        { key: 'a', line: 1, end: 2, html: '<p>a</p>' },
        { key: 'b', line: 4, end: 4, html: '<h2 id="b">b</h2>' },
      ],
      resources,
      { headings: [] },
    );
    const table = page.positions.get();
    expect(table.map((e) => [e.line, e.end])).toEqual([
      [1, 2],
      [4, 4],
    ]);
    page.positions.get();
    expect(page.positions.builds).toBe(1);
    expect(page.positions.indexOf(article.children[1] as Element)).toBe(1);
    page.relayout();
    page.positions.get();
    expect(page.positions.builds).toBe(2);
    article.remove();
  });
});
