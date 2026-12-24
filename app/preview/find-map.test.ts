// @vitest-environment happy-dom
// Step 14: find in page, minimap geometry, `Esc` order, print copy.
import { describe, expect, it } from 'vitest';
import type { Block, RenderInfo } from '../src/bridge';
import { Find, findRanges, firstAtOrBelow, foldCase, keptIndex } from './find';
import { dragRatio, mapOffset, mapScale, MAX_CANVAS, sectionAt, sliderRect } from './minimap';
import { closeTopmost, Page } from './page';
import { copyArticle, hostSelectors } from './print';

const resources = { dir: null, file: null, url: (p: string) => p };
const info: RenderInfo = { headings: [] };
const b = (key: string, html: string, line = 1): Block => ({ key, line, end: line, html });

function article(html: string): HTMLElement {
  document.body.innerHTML = `<article class="markdown-body">${html}</article>`;
  return document.querySelector('article') as HTMLElement;
}

describe('find: matches', () => {
  it('case-insensitive substrings over text nodes, UI / diagrams / front matter excluded', () => {
    const a = article(`
      <details class="front-matter"><summary>Foo</summary><table><tr><td>foo</td></tr></table></details>
      <h2><a class="hlink" href="#x">foo</a>Foo heading</h2>
      <div class="code"><div class="bar"><button>Foo</button><span class="lang">foo</span></div>
        <pre><span class="lnums">1</span><code>let foo = FOO;</code></pre></div>
      <div class="mermaid"><pre class="mermaid-src">graph foo</pre></div>
      <p>fOO and foofoo</p>`);
    const hits = findRanges(a, 'Foo');
    expect(hits.map((r) => r.toString())).toEqual(['Foo', 'foo', 'FOO', 'fOO', 'foo', 'foo']);
    expect(findRanges(a, '')).toEqual([]);
  });

  it('is capped', () => {
    const a = article(`<p>${'ab '.repeat(50)}</p>`);
    expect(findRanges(a, 'ab', 7)).toHaveLength(7);
  });

  it('keeps offsets when lowercasing changes the length', () => {
    expect(foldCase('İx')).toHaveLength(2);
    const a = article('<p>İstanbul X</p>');
    expect(findRanges(a, 'x').map((r) => r.startOffset)).toEqual([9]);
  });

  it('the first current match is the first at or below the top of the view', () => {
    const tops = [-300, -20, 0, 40, 900];
    expect(firstAtOrBelow(tops.length, (i) => tops[i] as number)).toBe(2);
    expect(firstAtOrBelow(2, (i) => [-50, -10][i] as number)).toBe(0); // all above: first
    expect(firstAtOrBelow(0, () => 0)).toBe(0);
  });

  it('keeps the current match after a recompute', () => {
    const a = article('<p>x a x</p><p>x b x</p><p>x c x</p>');
    const before = findRanges(a, 'x');
    const current = before[3] as Range; // second x of "x b x"
    // Same text: the same match.
    expect(keptIndex(current, 3, findRanges(a, 'x'))).toBe(3);
    // A new block above: the index follows the match.
    a.insertAdjacentHTML('afterbegin', '<p>x new</p>');
    expect(keptIndex(current, 3, findRanges(a, 'x'))).toBe(4);
    // Current match gone: the nearest one after it, or the last one.
    expect(keptIndex(null, 3, findRanges(a, 'x'))).toBe(3);
    expect(keptIndex(null, 9, findRanges(a, 'x'))).toBe(6);
    expect(keptIndex(current, 3, [])).toBe(-1);
  });
});

describe('find: panel', () => {
  function setup(): { page: Page; find: Find; changes: number[] } {
    document.body.innerHTML = '<article class="markdown-body"></article>';
    const page = new Page(document.querySelector('article') as HTMLElement, {
      toast: () => undefined,
      app: () => undefined,
    });
    const changes: number[] = [];
    const find = new Find({ changed: () => changes.push(find.hits.length) });
    page.use(find);
    return { page, find, changes };
  }
  const type = (q: string): void => {
    const input = document.querySelector('#mdv-find input') as HTMLInputElement;
    input.value = q;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  };
  const count = (): string => document.querySelector('#mdv-find .count')?.textContent ?? '';

  it('counts, wraps around, survives re-renders, clears on close', () => {
    const { page, find, changes } = setup();
    page.show([b('a', '<p>one two</p>'), b('b', '<p>two three two</p>', 2)], resources, info);
    find.open();
    expect(find.isOpen).toBe(true);
    type('two');
    expect(count()).toBe('1/3');
    find.step(-1);
    expect(count()).toBe('3/3');
    find.step(1);
    expect(count()).toBe('1/3');
    find.step(1);
    expect(count()).toBe('2/3');
    // Editing: the panel stays, counts follow, the current match stays on its block.
    page.show(
      [b('z', '<p>two</p>'), b('a', '<p>one two</p>', 2), b('b', '<p>two three two</p>', 3)],
      resources,
      info,
    );
    expect(find.isOpen).toBe(true);
    expect(count()).toBe('3/4');
    page.show([b('b', '<p>two three two</p>')], resources, info);
    expect(count()).toBe('1/2');
    expect(changes.at(-1)).toBe(2);
    find.close();
    expect(find.isOpen).toBe(false);
    expect(find.hits).toHaveLength(0);
    expect(count()).toBe('');
  });

  it('shows 0/0 without matches', () => {
    const { page, find } = setup();
    page.show([b('a', '<p>one</p>')], resources, info);
    find.open();
    type('zzz');
    expect(count()).toBe('0/0');
  });
});

describe('Esc order (RENDERING_SPEC §16)', () => {
  it('closes zoom, then help, then find, one per press; false when none is open', () => {
    const closed: string[] = [];
    const layer = (name: string) => {
      const l = {
        isOpen: true,
        close: () => {
          l.isOpen = false;
          closed.push(name);
        },
      };
      return l;
    };
    const layers = [layer('zoom'), layer('help'), layer('find')];
    expect(closeTopmost(layers)).toBe(true);
    expect(closeTopmost(layers)).toBe(true);
    expect(closeTopmost(layers)).toBe(true);
    expect(closeTopmost(layers)).toBe(false);
    expect(closed).toEqual(['zoom', 'help', 'find']);
  });
});

describe('minimap geometry (RENDERING_SPEC §13)', () => {
  it('scales the content width to the map; long pages shrink under the canvas cap', () => {
    const s = mapScale(110, 820, 5000, 2);
    expect(s.sx).toBeCloseTo((110 - 16) / 820);
    expect(s.sy).toBe(s.sx);
    expect(s.height).toBe(Math.ceil(5000 * s.sy));
    expect(s.dpr).toBe(2);
    const long = mapScale(110, 820, 1_000_000, 2);
    expect(long.sy).toBeCloseTo(MAX_CANVAS / 1_000_000);
    expect(long.height * long.dpr).toBeLessThanOrEqual(MAX_CANVAS + 1);
  });

  it('scrolls the drawing proportionally only when taller than the view', () => {
    expect(mapOffset(500, 1000, 400, 600)).toBe(0);
    expect(mapOffset(0, 1000, 1600, 600)).toBe(0);
    expect(mapOffset(500, 1000, 1600, 600)).toBe(500);
    expect(mapOffset(1000, 1000, 1600, 600)).toBe(1000);
    expect(mapOffset(2000, 1000, 1600, 600)).toBe(1000); // overscroll clamped
  });

  it('places the slider over the visible part, at least 8 px high', () => {
    expect(sliderRect(1000, 800, 0.1, 0)).toEqual({ top: 100, height: 80 });
    expect(sliderRect(1000, 800, 0.1, 40)).toEqual({ top: 60, height: 80 });
    expect(sliderRect(0, 800, 0.001, 0).height).toBe(8);
  });

  it('drags the page so the slider travel covers the whole scroll range', () => {
    // Drawing fits: pointer px / scale.
    expect(dragRatio(300, 600, 800, 2000, 0.1)).toBe(10);
    // Drawing taller than the map: travel = map height − slider height.
    expect(dragRatio(1600, 600, 800, 10000, 0.1)).toBeCloseTo(10000 / (600 - 80));
  });

  it('names the section under the pointer', () => {
    const heads: [number, string][] = [
      [0, 'Intro'],
      [500, 'Usage'],
      [1200, 'API'],
    ];
    expect(sectionAt(heads, 10)).toBe('Intro');
    expect(sectionAt(heads, 700)).toBe('Usage');
    expect(sectionAt(heads, 5000)).toBe('API');
    expect(sectionAt([[100, 'A']], 50)).toBe('');
  });
});

describe('find: highlights', () => {
  /** Runs `test` with a Highlight API of plain sets. */
  function withHighlights(test: (registry: Map<string, Set<Range>>) => void): void {
    const names = ['CSS', 'Highlight'] as const;
    const before = names.map((n) => Object.getOwnPropertyDescriptor(window, n));
    const registry = new Map<string, Set<Range>>();
    const stubs = { CSS: { highlights: registry }, Highlight: Set };
    for (const n of names)
      Object.defineProperty(window, n, { value: stubs[n], configurable: true, writable: true });
    try {
      test(registry);
    } finally {
      names.forEach((n, i) => {
        const d = before[i];
        Reflect.deleteProperty(window, n);
        if (d) Object.defineProperty(window, n, d);
      });
    }
  }

  it('changes the same two highlights between queries (WebKit repaints only those)', () => {
    withHighlights((registry) => {
      const a = article('<p>the them</p><p>the theme</p>');
      const find = new Find({ changed: () => undefined });
      new Page(a, { toast: () => undefined, app: () => undefined }).use(find);
      const [hit, cur] = [registry.get('mdv-hit'), registry.get('mdv-cur')];
      const input = document.querySelector('#mdv-find input') as HTMLInputElement;
      const search = (q: string): string[][] => {
        input.value = q;
        const painted = a.style.backgroundPosition;
        find.search();
        // The document repainted: a cleared range leaves strips in WebKit.
        expect(a.style.backgroundPosition).not.toBe(painted);
        // Never replaced nor deleted.
        expect(registry.get('mdv-hit')).toBe(hit);
        expect(registry.get('mdv-cur')).toBe(cur);
        return [hit, cur].map((h) => [...(h ?? [])].map((r) => r.toString()));
      };
      find.open();
      expect(search('the')).toEqual([['the', 'the', 'the', 'the'], ['the']]);
      expect(search('them')).toEqual([['them', 'them'], ['them']]);
      find.step(1);
      expect([...(cur ?? [])]).toEqual([find.hits[1]]);
      expect(search('themx')).toEqual([[], []]);
      expect(search('the')[0]).toHaveLength(4);
      expect(search('')).toEqual([[], []]);
      search('the');
      const painted = a.style.backgroundPosition;
      find.close();
      expect([hit?.size, cur?.size]).toEqual([0, 0]);
      expect(a.style.backgroundPosition).not.toBe(painted);
    });
  });
});

describe('print copy (RENDERING_SPEC §18)', () => {
  it('turns :root selectors into :host for the shadow root', () => {
    expect(hostSelectors(':root{--a:1}')).toBe(':host{--a:1}');
    expect(hostSelectors(':root.ln .markdown-body .code .lnums{x:1}')).toBe(
      ':host(.ln) .markdown-body .code .lnums{x:1}',
    );
    expect(hostSelectors(':root:not(.no-map) #mdv-map, :root[data-view=split] #TOC{}')).toBe(
      ':host(:not(.no-map)) #mdv-map, :host([data-view=split]) #TOC{}',
    );
  });

  it('copies the article with the diagrams of shadow roots', () => {
    const a = article('<div class="mermaid"><div class="mermaid-svg"></div></div><p>x</p>');
    a.id = 'content';
    const holder = a.querySelector('.mermaid-svg') as HTMLElement;
    holder.attachShadow({ mode: 'open' }).innerHTML = '<svg id="d"></svg>';
    const copy = copyArticle(a);
    expect(copy.id).toBe('');
    expect(copy.querySelector('p')?.textContent).toBe('x');
    expect(copy.querySelector('.mermaid-svg')?.shadowRoot?.innerHTML).toBe('<svg id="d"></svg>');
  });
});
