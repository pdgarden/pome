// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isMac } from '../src/webview-guard';
import { Jump, jumpElement, jumpRequest, wordAt, type Caret } from './jump';
import type { Page } from './page';

function article(html: string): HTMLElement {
  const a = document.createElement('article');
  a.innerHTML = html.trim();
  document.body.append(a);
  return a;
}

/** Caret at `offset` in the first text node of `el` containing `text`. */
function caretIn(el: Element, text: string, offset: number): Caret {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if (n.textContent?.includes(text))
      return { node: n, offset: n.textContent.indexOf(text) + offset };
  throw new Error(`no text ${text}`);
}

describe('wordAt', () => {
  it('the word under or just before the offset', () => {
    expect(wordAt('hello world', 7)).toEqual({ word: 'world', start: 6 });
    expect(wordAt('hello world', 5)).toEqual({ word: 'hello', start: 0 });
    expect(wordAt('a, b', 2)).toBeNull();
    expect(wordAt('café au lait', 1)).toEqual({ word: 'café', start: 0 });
  });
});

describe('jumpElement', () => {
  const a = article(`
<ul data-src-line="1" data-src-end="2"><li data-src-line="1" data-src-end="1"><p>one <a href="#x">link</a></p></li></ul>
<div class="code" data-lines="1" data-src-line="4" data-src-end="6"><div class="bar"><button>Copy</button></div><pre><code>x</code></pre></div>`);

  it('the deepest positioned element', () => {
    const p = a.querySelector('p') as Element;
    expect(jumpElement(p, a)?.tagName).toBe('LI');
    expect(jumpElement(a.querySelector('code'), a)?.className).toBe('code');
  });

  it('links, buttons and anything outside the article are not targets', () => {
    expect(jumpElement(a.querySelector('a'), a)).toBeNull();
    expect(jumpElement(a.querySelector('button'), a)).toBeNull();
    const overlay = document.createElement('div');
    overlay.id = 'mdv-zoom';
    overlay.setAttribute('data-src-line', '1');
    document.body.append(overlay);
    expect(jumpElement(overlay, a)).toBeNull();
    expect(jumpElement(null, a)).toBeNull();
  });
});

describe('jumpRequest', () => {
  it('a paragraph: its lines and the clicked word', () => {
    const a = article('<p data-src-line="3" data-src-end="4">go to go</p>');
    const p = a.firstElementChild as Element;
    const req = jumpRequest(p, p, caretIn(p, 'go to go', 7));
    expect(req).toMatchObject({ line: 3, end: 4, word: 'go' });
    expect(req.fraction).toBeCloseTo(7 / 8);
  });

  it('a table cell sends its index', () => {
    const a = article(
      '<table><tr data-src-line="5" data-src-end="5"><td data-src-line="5" data-src-end="5">a</td><td data-src-line="5" data-src-end="5">bee</td></tr></table>',
    );
    const td = a.querySelectorAll('td')[1] as Element;
    expect(jumpRequest(td, td, caretIn(td, 'bee', 1))).toMatchObject({
      line: 5,
      word: 'bee',
      cell: 1,
    });
  });

  it('rendered math: block start', () => {
    const a = article(
      '<p data-src-line="2" data-src-end="2">see <span class="math"><math><mi>x</mi></math></span></p>',
    );
    const p = a.firstElementChild as Element;
    const mi = a.querySelector('mi') as Element;
    expect(jumpRequest(p, mi, caretIn(mi, 'x', 0))).toEqual({
      line: 2,
      end: 2,
      word: null,
      fraction: 0,
    });
  });

  it('a fenced code block: the clicked code line (after the fence)', () => {
    const a = article(
      '<div class="code" data-lines="2" data-src-line="10" data-src-end="13"><pre><span class="lnums">1\n2</span><code>let a\nlet b\n</code></pre></div>',
    );
    const box = a.firstElementChild as Element;
    const code = a.querySelector('code') as Element;
    expect(jumpRequest(box, code, caretIn(code, 'let b', 4))).toMatchObject({
      line: 12,
      end: 12,
      word: 'b',
    });
    // Below the last line (after the code's final newline): still the last line.
    const text = code.firstChild as Node;
    expect(
      jumpRequest(box, code, { node: text, offset: text.textContent?.length ?? 0 }),
    ).toMatchObject({ line: 12 });
    const nums = a.querySelector('.lnums') as Element;
    expect(jumpRequest(box, nums, caretIn(nums, '2', 0))).toMatchObject({ line: 12, word: null });
  });

  it('an indented code block has no fence line', () => {
    const a = article(
      '<div class="code" data-lines="2" data-src-line="20" data-src-end="21"><pre><code>one\ntwo\n</code></pre></div>',
    );
    const box = a.firstElementChild as Element;
    const code = a.querySelector('code') as Element;
    expect(jumpRequest(box, code, caretIn(code, 'two', 1))).toMatchObject({
      line: 21,
      word: 'two',
    });
  });

  it('no caret: block start', () => {
    const a = article('<h2 data-src-line="7" data-src-end="7">Title</h2>');
    const h = a.firstElementChild as Element;
    expect(jumpRequest(h, h, null)).toMatchObject({ line: 7, word: null });
  });
});

describe('Jump trigger (step 26: Mod+Click only)', () => {
  function setup(): { a: HTMLElement; sent: unknown[] } {
    const a = article('<p data-src-line="3" data-src-end="3">hello world</p>');
    const sent: unknown[] = [];
    const page = {
      doc: document,
      article: a,
      app: () => ({ jumpToSource: (r: unknown) => sent.push(r) }),
    } as unknown as Page;
    new Jump().init(page);
    return { a, sent };
  }
  const mod = isMac() ? { metaKey: true } : { ctrlKey: true };

  it('a double-click keeps the native selection: no jump', () => {
    const { a, sent } = setup();
    const p = a.querySelector('p') as HTMLElement;
    const ev = new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 });
    p.dispatchEvent(ev);
    expect(sent).toEqual([]);
    expect(ev.defaultPrevented).toBe(false);
    a.remove();
  });

  it('Mod+Click on content jumps; a plain click does not', () => {
    const { a, sent } = setup();
    const p = a.querySelector('p') as HTMLElement;
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(sent).toEqual([]);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ...mod });
    p.dispatchEvent(ev);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ line: 3, end: 3 });
    expect(ev.defaultPrevented).toBe(true);
    a.remove();
  });
});
