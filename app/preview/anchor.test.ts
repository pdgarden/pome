// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { type Anchor, anchorTarget, captureAnchor, restoreAnchor } from './anchor';

function capture(els: Element[]): Anchor {
  const a = captureAnchor(els);
  if (!a) throw new Error('no anchor');
  return a;
}

function el(els: HTMLElement[], i: number): HTMLElement {
  const e = els[i];
  if (!e) throw new Error(`no block ${i}`);
  return e;
}

/** Blocks 100 px high, the viewport scrolled to `scroll`. */
function blocks(n: number, scroll: number): HTMLElement[] {
  const parent = document.createElement('div');
  document.body.append(parent);
  return Array.from({ length: n }, (_, i) => {
    const el = document.createElement('p');
    el.getBoundingClientRect = () =>
      ({ top: i * 100 - scroll, bottom: (i + 1) * 100 - scroll }) as DOMRect;
    parent.append(el);
    return el;
  });
}

describe('captureAnchor', () => {
  it('takes the first block whose bottom is below the top of the view', () => {
    const els = blocks(50, 1234);
    const a = capture(els);
    expect(a.index).toBe(12);
    expect(a.top).toBe(-34);
  });

  it('at the very top, the first block', () => {
    expect(capture(blocks(5, 0)).index).toBe(0);
  });

  it('nothing to anchor on', () => {
    expect(captureAnchor([])).toBeNull();
  });
});

describe('anchorTarget / restoreAnchor', () => {
  it('falls back to the nearest surviving block before a removed anchor', () => {
    const els = blocks(10, 450);
    const a = capture(els);
    expect(a.index).toBe(4);
    el(els, 4).remove();
    el(els, 3).remove();
    expect(anchorTarget(a)).toBe(el(els, 2));
    els.slice(0, 3).forEach((e) => {
      e.remove();
    });
    expect(anchorTarget(a)).toBeNull();
  });

  it('scrolls by how much the anchor moved', () => {
    const els = blocks(10, 450);
    const a = capture(els);
    // Three lines inserted above: the anchor is now 60 px lower.
    el(els, 4).getBoundingClientRect = () => ({ top: a.top + 60, bottom: a.top + 160 }) as DOMRect;
    const scroller = { scrollTop: 450 } as Element;
    restoreAnchor(a, scroller);
    expect(scroller.scrollTop).toBe(510);
  });
});
