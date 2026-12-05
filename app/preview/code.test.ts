// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Block, RenderInfo } from '../src/bridge';
import { codeModeLabel, nextCodeMode } from '../src/settings';
import { CodeBlocks, codeModeOf, lineNumbers, setCodeMode } from './code';
import { Highlighter, type Engine } from './highlight';
import { Overflow } from './overflow';
import { DEFAULT_PREFS, Page } from './page';
import { Tables } from './tables';

const resources = { dir: null, file: null, url: (p: string) => p };
const info: RenderInfo = { headings: [] };

const codeBlock = (key: string, text: string, lang = 'rust'): Block => ({
  key,
  line: 1,
  end: 3,
  html: `<div class="code" data-lines="${text.split('\n').length}"><pre><code class="language-${lang}" data-lang="${lang}">${text}\n</code></pre></div>`,
});
const table = (key: string): Block => ({
  key,
  line: 1,
  end: 3,
  html: '<div class="table"><div class="table-wrap"><table><thead><tr><th>a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table></div></div>',
});
const para = (key: string): Block => ({ key, line: 1, end: 1, html: `<p>${key}</p>` });
const list = (key: string): Block => ({
  key,
  line: 1,
  end: 5,
  html: '<ul><li><p>x</p><div class="code" data-lines="1"><pre><code>y = 1\n</code></pre></div></li></ul>',
});

const engine: Engine = {
  prepare: () => new Promise(() => {}),
  highlight: () => null,
};

function setup() {
  document.body.innerHTML = '<article class="markdown-body"></article>';
  const article = document.querySelector('article') as HTMLElement;
  const page = new Page(article, { toast: () => {}, app: () => undefined });
  const overflow = new Overflow();
  const code = new CodeBlocks(overflow, new Highlighter({ engine, later: () => {} }));
  const tables = new Tables(overflow);
  page.use(overflow, code, tables);
  const show = (blocks: Block[]) => page.show(blocks, resources, info);
  const boxes = () => [...article.querySelectorAll<HTMLElement>('.code')];
  return { page, article, code, tables, overflow, show, boxes };
}

describe('code mode helpers', () => {
  it('w cycles scroll → wrap → wide → scroll', () => {
    expect(nextCodeMode('scroll')).toBe('wrap');
    expect(nextCodeMode('wrap')).toBe('wide');
    expect(nextCodeMode('wide')).toBe('scroll');
    expect(codeModeLabel('wide')).toBe('full width');
  });

  it('line numbers come from data-lines, else from the text', () => {
    expect(lineNumbers('3', 'a')).toBe('1\n2\n3');
    expect(lineNumbers(undefined, 'a\nb\n')).toBe('1\n2');
    expect(lineNumbers('-1', 'a')).toBe('1');
    expect(lineNumbers('x', '')).toBe('1');
    expect(lineNumbers('1e9', 'a').split('\n')).toHaveLength(100_000);
  });

  it('modes are exclusive', () => {
    const box = document.createElement('div');
    setCodeMode(box, 'wrap');
    setCodeMode(box, 'wide');
    expect(codeModeOf(box)).toBe('wide');
    expect(box.classList.contains('wrap')).toBe(false);
  });
});

describe('CodeBlocks', () => {
  it('adds the toolbar, label and gutter inside the Rust wrapper', () => {
    const { show, boxes } = setup();
    show([codeBlock('a', 'fn a() {}\nfn b() {}')]);
    const [box] = boxes();
    expect(box?.dataset.lines).toBe('2');
    const bar = box?.querySelector(':scope > .bar');
    expect([...(bar?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      'Wrap',
      'Expand',
      'Copy',
    ]);
    expect(bar?.querySelector('.lang')?.textContent).toBe('rust');
    const nums = box?.querySelector(':scope > pre > .lnums');
    expect(nums?.textContent).toBe('1\n2');
    expect(nums?.getAttribute('aria-hidden')).toBe('true');
    // The gutter isn't part of the code (not copied).
    expect(box?.querySelector('code')?.textContent).toBe('fn a() {}\nfn b() {}\n');
  });

  it('sets up a kept block once, and blocks nested in lists', () => {
    const { show, code, article } = setup();
    show([codeBlock('a', 'x'), list('l')]);
    expect(code.setups).toBe(2);
    show([para('p'), codeBlock('a', 'x'), list('l')]);
    expect(code.setups).toBe(2);
    expect(article.querySelectorAll('.bar')).toHaveLength(2);
    const nested = article.querySelector('ul .code .bar');
    expect(nested?.querySelector('.lang')).toBeNull();
  });

  it('ignores a forged .code without the pre > code structure', () => {
    const { show, code } = setup();
    show([{ key: 'f', line: 1, end: 1, html: '<div class="code" data-lines="9">fake</div>' }]);
    expect(code.setups).toBe(0);
  });

  it('a per-block choice survives edits elsewhere and unrelated settings', () => {
    const { show, boxes, page } = setup();
    show([codeBlock('a', 'x'), codeBlock('b', 'y')]);
    const wrap = boxes()[0]?.querySelector<HTMLButtonElement>('.wrap-btn');
    wrap?.click();
    expect(codeModeOf(boxes()[0] as Element)).toBe('wrap');
    expect(wrap?.getAttribute('aria-pressed')).toBe('true');
    show([para('p'), codeBlock('a', 'x'), codeBlock('c', 'z')]);
    page.setPrefs({ ...DEFAULT_PREFS, toc: false });
    expect(boxes().map(codeModeOf)).toEqual(['wrap', 'scroll']);
    // Clicking again goes back to scroll.
    wrap?.click();
    expect(codeModeOf(boxes()[0] as Element)).toBe('scroll');
  });

  it('w (codeMode pref) sets every block, and new blocks follow it', () => {
    const { show, boxes, page } = setup();
    show([codeBlock('a', 'x')]);
    boxes()[0]?.querySelector<HTMLButtonElement>('.wide-btn')?.click();
    page.setPrefs({ ...DEFAULT_PREFS, codeMode: 'wrap' });
    show([codeBlock('a', 'x'), codeBlock('b', 'y')]);
    expect(boxes().map(codeModeOf)).toEqual(['wrap', 'wrap']);
  });

  it('l (lineNumbers pref) marks the root', () => {
    const { page } = setup();
    page.setPrefs({ ...DEFAULT_PREFS, lineNumbers: true });
    expect(page.root.classList.contains('ln')).toBe(true);
    page.setPrefs(DEFAULT_PREFS);
    expect(page.root.classList.contains('ln')).toBe(false);
  });
});

describe('Tables', () => {
  it('adds Expand once; e sets every table; a choice survives other edits', () => {
    const { show, page, article } = setup();
    show([table('t1'), table('t2')]);
    const boxes = () => [...article.querySelectorAll('.table')];
    expect(article.querySelectorAll('.table > .bar > .wide-btn')).toHaveLength(2);
    boxes()[0]?.querySelector<HTMLButtonElement>('.wide-btn')?.click();
    show([para('p'), table('t1'), table('t2')]);
    expect(article.querySelectorAll('.table > .bar')).toHaveLength(2);
    expect(boxes().map((b) => b.classList.contains('wide'))).toEqual([true, false]);
    page.setPrefs({ ...DEFAULT_PREFS, tablesWide: true });
    expect(boxes().map((b) => b.classList.contains('wide'))).toEqual([true, true]);
  });
});

describe('Overflow', () => {
  it('measures only new boxes, all of them after a layout change, wrap / wide never', () => {
    const { show, page, overflow, boxes } = setup();
    show([codeBlock('a', 'x'), codeBlock('b', 'y'), table('t')]);
    page.frame();
    expect(overflow.measured).toBe(3);
    show([codeBlock('a', 'x'), codeBlock('b', 'y'), table('t'), codeBlock('c', 'z')]);
    page.frame();
    expect(overflow.measured).toBe(1);
    page.frame();
    expect(overflow.measured).toBe(0); // a plain scroll frame: nothing measured
    setCodeMode(boxes()[0] as Element, 'wrap');
    overflow.layoutChanged();
    page.frame();
    expect(overflow.measured).toBe(3);
  });
});
