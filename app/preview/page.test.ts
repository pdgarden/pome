// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Block, RenderInfo } from '../src/bridge';
import { DEFAULT_PREFS, Page, type Feature } from './page';

const block = (key: string, line: number): Block => ({
  key,
  line,
  end: line,
  html: `<p class="${key}">${key}</p>`,
});
const doc = (keys: string[]): Block[] => keys.map((k, i) => block(k, i + 1));
const resources = { dir: null, file: null, url: (p: string) => p };
const info: RenderInfo = { headings: [] };

class Recorder implements Feature {
  calls: string[] = [];
  inserted: string[][] = [];
  init(): void {
    this.calls.push('init');
  }
  blocksInserted(els: Element[]): void {
    this.calls.push('blocksInserted');
    this.inserted.push(els.map((e) => e.className));
  }
  rendered(): void {
    this.calls.push('rendered');
  }
  layoutChanged(): void {
    this.calls.push('layoutChanged');
  }
  scrolled(): void {
    this.calls.push('scrolled');
  }
}

function setup(): { page: Page; rec: Recorder } {
  document.body.innerHTML = '<article id="content"></article>';
  const article = document.getElementById('content') as HTMLElement;
  const rec = new Recorder();
  const page = new Page(article, { toast: () => undefined, app: () => undefined }).use(rec);
  return { page, rec };
}

describe('preview feature hooks', () => {
  it('blocksInserted gets exactly the inserted blocks, then rendered runs', () => {
    const { page, rec } = setup();
    page.show(doc(['a', 'b', 'c']), resources, info);
    page.show(doc(['a', 'x', 'c', 'y']), resources, info);
    page.show(doc(['a', 'x', 'c', 'y']), resources, info); // nothing new
    expect(rec.inserted).toEqual([
      ['a', 'b', 'c'],
      ['x', 'y'],
    ]);
    expect(rec.calls).toEqual([
      'init',
      'blocksInserted',
      'rendered',
      'blocksInserted',
      'rendered',
      'rendered',
    ]);
  });

  it('a reset (resource folder changed) re-inserts every block', () => {
    const { page, rec } = setup();
    page.show(doc(['a', 'b']), resources, info);
    page.show(doc(['a', 'b']), { ...resources, dir: '/other' }, info);
    expect(rec.inserted).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
  });

  it('frame runs layoutChanged only after a layout change, scrolled every time', () => {
    const { page, rec } = setup();
    rec.calls = [];
    page.setPrefs({ ...DEFAULT_PREFS, language: 'fr' });
    page.frame();
    page.frame();
    expect(rec.calls).toEqual(['layoutChanged', 'scrolled', 'scrolled']);
  });

  it('setView marks the root for the CSS (no top TOC in Split)', () => {
    const { page } = setup();
    page.setView('split');
    expect(document.documentElement.dataset.view).toBe('split');
  });
});
