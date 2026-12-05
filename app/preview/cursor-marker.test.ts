// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { blockHolding, markerTarget } from './cursor-marker';

function block(html: string): Element {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as Element;
}

describe('cursor marker target (EDITOR_SPEC §9)', () => {
  const list = block(`
<ul data-src-line="1" data-src-end="4">
<li data-src-line="1" data-src-end="1"><p data-src-line="1" data-src-end="1">a</p></li>
<li data-src-line="2" data-src-end="4"><p data-src-line="2" data-src-end="2">b</p><p data-src-line="4" data-src-end="4">para</p></li>
</ul>`);

  it('deepest positioned element holding the line', () => {
    expect(markerTarget(list, 1).textContent).toBe('a');
    expect(markerTarget(list, 4).textContent).toBe('para');
  });

  it('a line between inner elements: their parent', () => {
    expect(markerTarget(list, 3).tagName).toBe('LI');
  });

  it('table rows, never cells', () => {
    const table = block(`
<div class="table" data-src-line="6" data-src-end="8"><table>
<thead><tr data-src-line="6" data-src-end="6"><th data-src-line="6" data-src-end="6">x</th></tr></thead>
<tbody><tr data-src-line="8" data-src-end="8"><td data-src-line="8" data-src-end="8">1</td></tr></tbody>
</table></div>`);
    expect(markerTarget(table, 8).tagName).toBe('TR');
    expect(markerTarget(table, 7)).toBe(table);
  });

  it('a block without inner positions: itself', () => {
    const p = block('<pre data-src-line="3" data-src-end="9"><code>x</code></pre>');
    expect(markerTarget(p, 5)).toBe(p);
  });
});

describe('cursor marker block', () => {
  const pos = (el: Element, line: number, end: number) => ({ el, top: 0, height: 10, line, end });
  const fn = block(`
<section class="footnotes" data-src-line="3" data-src-end="20"><ol>
<li data-src-line="3" data-src-end="3"><p data-src-line="3" data-src-end="3">note</p></li>
</ol></section>`);
  const p1 = block('<p data-src-line="1" data-src-end="4">a</p>');
  const p2 = block('<p data-src-line="10" data-src-end="12">b</p>');
  const table = [pos(p1, 1, 4), pos(p2, 10, 12), pos(fn, 3, 20)];

  it('the block holding the line, none between blocks', () => {
    expect(blockHolding(table, 11)?.el).toBe(p2);
    expect(blockHolding(table, 4)?.el).toBe(p1);
    expect(blockHolding(table, 7)).toBeUndefined();
  });

  it('a footnote definition line: the footnotes section at the end', () => {
    expect(blockHolding(table, 3)?.el).toBe(fn);
  });
});
