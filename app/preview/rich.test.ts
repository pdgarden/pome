// @vitest-environment happy-dom
// Step 13: math, Mermaid, footnote popover, zoom viewer (engines are fakes).
import { describe, expect, it } from 'vitest';
import type { Block, RenderInfo } from '../src/bridge';
import { Footnotes, noteOf, popContent, popLeft } from './footnotes';
import { MathRenderer, type MathEngine } from './math';
import { Diagrams, type MermaidEngine } from './mermaid';
import { closeTopmost, Page } from './page';
import { fit, MAX_SCALE, MIN_SCALE, topBlock, Zoom, zoomAt } from './zoom';

const resources = { dir: null, file: null, url: (p: string) => p };
const info: RenderInfo = { headings: [] };
const b = (key: string, html: string, line = 1): Block => ({ key, line, end: line, html });
const tick = () => new Promise((r) => setTimeout(r, 0));

function newPage(): Page {
  document.body.innerHTML = '<article class="markdown-body"></article>';
  const article = document.querySelector('article') as HTMLElement;
  return new Page(article, { toast: () => undefined, app: () => undefined });
}

// ---------------------------------------------------------------- math

function mathSetup() {
  const page = newPage();
  const calls: string[] = [];
  const tasks: (() => void)[] = [];
  let loads = 0;
  const engine: MathEngine = {
    toMathML(tex, display) {
      calls.push(tex);
      if (tex.includes('\\bad')) throw new Error('Undefined control sequence: \\bad');
      return `<math${display ? ' display="block"' : ''}><mi>${tex}</mi></math>`;
    },
  };
  const math = new MathRenderer({
    load: () => {
      loads++;
      return Promise.resolve(engine);
    },
    later: (f) => tasks.push(f),
  });
  page.use(math);
  const drain = async () => {
    for (let i = 0; i < 10; i++) {
      await tick();
      tasks.splice(0).forEach((f) => f());
    }
  };
  return { page, math, calls, drain, loads: () => loads };
}

const inline = (key: string, tex: string) =>
  b(key, `<p>x <span class="math" data-math="inline">${tex}</span></p>`);
const display = (key: string, tex: string) =>
  b(key, `<div class="math" data-math="display">${tex}\n</div>`);

describe('math', () => {
  it('loads nothing without math', async () => {
    const { page, drain, loads } = mathSetup();
    page.show([b('p', '<p>plain</p>')], resources, info);
    await drain();
    expect(loads()).toBe(0);
  });

  it('draws inline and display math, then serves undo from the cache', async () => {
    const { page, math, calls, drain, loads } = mathSetup();
    page.show([inline('a', 'x^2'), display('d', 'y')], resources, info);
    await drain();
    expect(loads()).toBe(1);
    const span = page.article.querySelector('span.math');
    expect(span?.innerHTML).toBe('<math><mi>x^2</mi></math>');
    expect(page.article.querySelector('div.math')?.innerHTML).toContain('display="block"');
    expect(calls).toEqual(['x^2', 'y']);
    // The block goes away and comes back (undo): drawn at once, no engine call.
    page.show([display('d', 'y')], resources, info);
    page.show([inline('a2', 'x^2'), display('d', 'y')], resources, info);
    expect(page.article.querySelector('span.math')?.innerHTML).toContain('<math>');
    expect(math.drawn).toBe(2);
  });

  it('keys the cache by mode', async () => {
    const { page, calls, drain } = mathSetup();
    page.show([inline('a', 'z'), display('d', 'z')], resources, info);
    await drain();
    expect(calls).toEqual(['z', 'z']);
  });

  it('shows a broken formula as source with the error as tooltip', async () => {
    const { page, drain } = mathSetup();
    page.show([inline('a', '\\bad'), inline('b', 'ok')], resources, info);
    await drain();
    const [bad, ok] = page.article.querySelectorAll<HTMLElement>('span.math');
    expect(bad?.textContent).toBe('\\bad');
    expect(bad?.classList.contains('math-error')).toBe(true);
    expect(bad?.title).toContain('Undefined control sequence');
    expect(ok?.innerHTML).toContain('<math>');
  });

  it('drops formulas whose block was removed before their turn', async () => {
    const { page, calls, drain } = mathSetup();
    page.show([inline('a', 'old')], resources, info);
    page.show([inline('b', 'new')], resources, info);
    await drain();
    expect(calls).toEqual(['new']);
  });
});

// ---------------------------------------------------------------- Mermaid

const diagram = (key: string, src: string) =>
  b(key, `<div class="mermaid"><pre class="mermaid-src">${src}\n</pre></div>`);

function mermaidSetup(o: { failLoad?: boolean } = {}) {
  const page = newPage();
  const calls: string[] = [];
  let release: (() => void) | null = null;
  let hold = false;
  const engine: MermaidEngine = {
    async render(id, src, theme) {
      calls.push(`${theme}:${src.trim()}`);
      if (hold) await new Promise<void>((r) => (release = r));
      if (src.includes('bad')) throw new Error('Parse error on line 1');
      return `<svg id="${id}" viewBox="0 0 100 50" data-theme="${theme}"><g></g></svg>`;
    },
  };
  const d = new Diagrams({
    load: () => (o.failLoad ? Promise.reject(new Error('offline')) : Promise.resolve(engine)),
  });
  page.use(d);
  return {
    page,
    d,
    calls,
    holdNext: () => (hold = true),
    release: () => {
      hold = false;
      release?.();
    },
  };
}

const svgTheme = (page: Page) =>
  page.article
    .querySelector('.mermaid-svg')
    ?.shadowRoot?.querySelector('svg')
    ?.getAttribute('data-theme');

const settle = async (d: Diagrams) => {
  for (let i = 0; i < 5; i++) {
    await tick();
    await d.idle;
  }
};

describe('Mermaid', () => {
  it('draws next to the hidden source; a broken diagram fails alone', async () => {
    const { page, d } = mermaidSetup();
    page.show([diagram('g', 'graph TD'), diagram('x', 'bad')], resources, info);
    await settle(d);
    const [good, bad] = page.article.querySelectorAll<HTMLElement>('div.mermaid');
    expect(good?.querySelector('.mermaid-svg')?.shadowRoot?.querySelector('svg')).not.toBeNull();
    expect(good?.querySelector<HTMLElement>('.mermaid-src')?.hidden).toBe(true);
    expect(d.svgOf(good as Element)).not.toBeNull();
    expect(bad?.classList.contains('failed')).toBe(true);
    expect(bad?.title).toContain('Parse error');
    expect(bad?.querySelector<HTMLElement>('.mermaid-src')?.hidden).toBe(false);
    expect(d.svgOf(bad as Element)).toBeNull();
  });

  it('caches by theme + source: undo and switching back are free', async () => {
    const { page, d, calls } = mermaidSetup();
    page.themeChanged('auto', 'light');
    page.show([diagram('g', 'graph TD')], resources, info);
    await settle(d);
    page.themeChanged('dark', 'dark');
    await settle(d);
    expect(svgTheme(page)).toBe('dark');
    page.themeChanged('light', 'light');
    await settle(d);
    expect(svgTheme(page)).toBe('default');
    page.show([], resources, info);
    page.show([diagram('g2', 'graph TD')], resources, info);
    await settle(d);
    expect(calls).toEqual(['default:graph TD', 'dark:graph TD']);
  });

  it('redraws with the Solarized theme of the appearance when the palette changes', async () => {
    const { page, d, calls } = mermaidSetup();
    page.themeChanged('light', 'light');
    page.show([diagram('g', 'graph TD')], resources, info);
    await settle(d);
    page.themeChanged('light', 'light', 'solarized');
    await settle(d);
    expect(svgTheme(page)).toBe('solarized-light');
    page.themeChanged('dark', 'dark', 'solarized');
    await settle(d);
    expect(svgTheme(page)).toBe('solarized-dark');
    expect(calls).toEqual([
      'default:graph TD',
      'solarized-light:graph TD',
      'solarized-dark:graph TD',
    ]);
  });

  it('does not redraw kept diagrams when text elsewhere changes', async () => {
    const { page, d, calls } = mermaidSetup();
    page.show([diagram('g', 'graph TD'), b('p', '<p>a</p>')], resources, info);
    await settle(d);
    page.show([diagram('g', 'graph TD'), b('p2', '<p>ab</p>')], resources, info);
    await settle(d);
    expect(calls).toHaveLength(1);
  });

  it('drops queued diagrams whose block was removed before their turn', async () => {
    const { page, d, calls, holdNext, release } = mermaidSetup();
    holdNext();
    page.show([diagram('a', 'graph A')], resources, info);
    await tick();
    // While A draws, typing replaces B twice: only the last one is drawn.
    page.show([diagram('a', 'graph A'), diagram('b1', 'graph B')], resources, info);
    page.show([diagram('a', 'graph A'), diagram('b2', 'graph BC')], resources, info);
    release();
    await settle(d);
    expect(calls).toEqual(['default:graph A', 'default:graph BC']);
  });

  it('keeps every source shown when Mermaid cannot load', async () => {
    const { page, d } = mermaidSetup({ failLoad: true });
    page.show([diagram('g', 'graph TD'), diagram('h', 'graph LR')], resources, info);
    await settle(d);
    const boxes = [...page.article.querySelectorAll<HTMLElement>('div.mermaid')];
    expect(boxes.every((x) => x.classList.contains('failed'))).toBe(true);
    expect(boxes.every((x) => x.querySelector('.mermaid-svg') === null)).toBe(true);
  });

  it('ignores a forged box without the source element', async () => {
    const { page, d, calls } = mermaidSetup();
    page.show([b('f', '<div class="mermaid">graph TD</div>')], resources, info);
    await settle(d);
    expect(calls).toEqual([]);
  });
});

// ---------------------------------------------------------------- footnotes

const footnoteDoc = (noteKey = 'n', noteText = 'Note A.'): Block[] => [
  b(
    'p',
    '<p>Ref<sup class="footnote-ref"><a href="#fn-a" id="fnref-a">1</a></sup> ' +
      'bad<sup class="footnote-ref"><a href="#content-x" id="fnref-x">2</a></sup></p>',
  ),
  b('h', '<h2 id="content-x">Not a note</h2>'),
  b(
    noteKey,
    '<section class="footnotes"><ol><li id="fn-a" data-src-line="7"><p data-src-line="7">' +
      `${noteText} <a href="#fnref-a" class="footnote-backref">↩</a> ` +
      '<a href="#fnref-a-2" class="footnote-backref">↩<sup class="footnote-ref">2</sup></a></p></li></ol></section>',
  ),
];

describe('footnote popover', () => {
  it('copies the note without back links, ids or positions', () => {
    const page = newPage();
    page.show(footnoteDoc(), resources, info);
    const note = document.getElementById('fn-a') as Element;
    const div = document.createElement('div');
    div.append(popContent(note));
    expect(div.textContent?.trim()).toBe('Note A.');
    expect(div.querySelector('[id], [data-src-line], .footnote-backref')).toBeNull();
  });

  it('only resolves references to footnotes of the article', () => {
    const page = newPage();
    page.show(footnoteDoc(), resources, info);
    const [good, bad] = page.article.querySelectorAll<HTMLAnchorElement>('sup a');
    expect(noteOf(good as HTMLAnchorElement, page.article)?.id).toBe('fn-a');
    expect(noteOf(bad as HTMLAnchorElement, page.article)).toBeNull();
  });

  it('places the popover centered, 8px from the edge and the minimap', () => {
    expect(popLeft(400, 20, 200, 1000, 110)).toBe(310);
    expect(popLeft(10, 20, 200, 1000, 110)).toBe(8);
    expect(popLeft(950, 20, 200, 1000, 110)).toBe(1000 - 110 - 200 - 8);
  });

  it('closes when its note changes, stays when it does not', () => {
    const page = newPage();
    const f = new Footnotes(document);
    page.use(f);
    page.show(footnoteDoc(), resources, info);
    const ref = page.article.querySelector<HTMLAnchorElement>('sup a') as HTMLAnchorElement;
    f.show(ref);
    expect(f.open).toBe(true);
    expect(f.pop.textContent).toContain('Note A.');
    page.show([...footnoteDoc(), b('z', '<p>more</p>')], resources, info);
    expect(f.open).toBe(true);
    page.show(footnoteDoc('n2', 'Note A, edited.'), resources, info);
    expect(f.open).toBe(false);
  });
});

// ---------------------------------------------------------------- zoom

describe('zoom viewer', () => {
  it('fits within 90 % × 85 %, upscaling at most ×2 images and ×6 diagrams', () => {
    expect(fit(100, 100, 1000, 1000, 'image').k).toBe(2);
    expect(fit(100, 100, 1000, 1000, 'diagram').k).toBe(6);
    const big = fit(2000, 1000, 1000, 800, 'image');
    expect(big.k).toBeCloseTo(0.45);
    expect(big.tx).toBeCloseTo((1000 - 2000 * 0.45) / 2);
    expect(big.ty).toBeCloseTo((800 - 1000 * 0.45) / 2);
  });

  it('zooms around the pointer within bounds', () => {
    const f = { k: 1, tx: 0, ty: 0 };
    const z = zoomAt(f, 100, 50, -100, false);
    expect(z.k).toBeGreaterThan(1);
    // The point under the pointer stays put.
    expect((100 - z.tx) / z.k).toBeCloseTo(100);
    expect((50 - z.ty) / z.k).toBeCloseTo(50);
    expect(zoomAt(f, 0, 0, -1e6, false).k).toBe(MAX_SCALE);
    expect(zoomAt(f, 0, 0, 1e6, false).k).toBe(MIN_SCALE);
  });

  it('opens on an image not in a link, closes first on Esc', () => {
    const page = newPage();
    const zoom = new Zoom({ diagramSvg: () => null });
    page.use(zoom);
    page.show(
      [
        b('i', '<p><img src="a.png" width="40" height="30"></p>'),
        b('l', '<p><a href="x"><img src="b.png" width="40" height="30"></a></p>'),
      ],
      resources,
      info,
    );
    const [plain, linked] = page.article.querySelectorAll('img');
    linked?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(zoom.isOpen).toBe(false);
    plain?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(zoom.isOpen).toBe(true);
    expect(document.querySelector('#mdv-zoom .hint')?.textContent).toContain('scroll to zoom');
    // Single keys are off through the `previewZoom` term of their `when` (keymap).
    const help = { isOpen: true, close: () => (help.isOpen = false) };
    expect(closeTopmost([zoom, help])).toBe(true);
    expect(zoom.isOpen).toBe(false);
    expect(help.isOpen).toBe(true);
    expect(document.getElementById('mdv-zoom')).toBeNull();
  });

  it('closes when the block it came from is replaced', () => {
    const page = newPage();
    const zoom = new Zoom({ diagramSvg: () => null });
    page.use(zoom);
    const img = b('i', '<p><img src="a.png" width="40" height="30"></p>');
    page.show([img, b('p', '<p>a</p>')], resources, info);
    page.article.querySelector('img')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    page.show([img, b('p2', '<p>ab</p>')], resources, info);
    expect(zoom.isOpen).toBe(true);
    page.show([b('i2', '<p><img src="c.png" width="40" height="30"></p>')], resources, info);
    expect(zoom.isOpen).toBe(false);
  });

  it('finds the top-level block of a node', () => {
    const page = newPage();
    page.show([b('l', '<ul><li><p><img src="x"></p></li></ul>')], resources, info);
    const img = page.article.querySelector('img') as Element;
    expect(topBlock(img, page.article)?.tagName).toBe('UL');
  });
});
