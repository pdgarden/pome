// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { BlockPosition } from './positions';
import { revealScrollTop, revealTarget } from './reveal';

function block(html: string): Element {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as Element;
}

const pos = (el: Element, line: number, end: number, top: number): BlockPosition => ({
  el,
  top,
  height: 20,
  line,
  end,
});

describe('reveal target (EDITOR_SPEC §9)', () => {
  const list = block(
    '<ul data-src-line="3" data-src-end="4"><li data-src-line="3" data-src-end="3">a</li><li data-src-line="4" data-src-end="4">b</li></ul>',
  );
  const p1 = block('<p data-src-line="1" data-src-end="1">x</p>');
  const p2 = block('<p data-src-line="7" data-src-end="7">y</p>');
  const table = [pos(p1, 1, 1, 0), pos(list, 3, 4, 40), pos(p2, 7, 7, 80)];

  it('the cursor marker target: the list item holding the line', () => {
    expect(revealTarget(table, 4)?.textContent).toBe('b');
    expect(revealTarget(table, 1)).toBe(p1);
  });

  it('a line between blocks: the next block; past the end: the last', () => {
    expect(revealTarget(table, 5)).toBe(p2);
    expect(revealTarget(table, 30)).toBe(p2);
    expect(revealTarget([], 3)).toBeNull();
  });

  it('lands at a third of the view, clamped', () => {
    expect(revealScrollTop(900, { height: 600, max: 5000 })).toBe(700);
    expect(revealScrollTop(100, { height: 600, max: 5000 })).toBe(0);
    expect(revealScrollTop(9000, { height: 600, max: 5000 })).toBe(5000);
  });
});
