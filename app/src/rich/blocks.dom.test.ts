// @vitest-environment happy-dom
/**
 * Rich complex blocks (step 34, RICH_SPEC §2, §5): placement on the render's
 * ranges (same source only), reveal by selection, stale blocks after an
 * edit, widget reuse across renders, arrows into a replaced block,
 * large-file gating, inline math and images.
 */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import type { Block, ResourceResolver } from '../bridge';
import { markdownSupport } from '../editor';
import { parsed } from '../test-state';
import { applyRender, richExtension } from './index';
import { blockLinkNavigation } from '../webview-guard';
import { kindOf, placeBlocks } from './place';
import { richOptions } from './test-options';
import type { RichOptions } from './index';

afterEach(() => document.body.replaceChildren());

const res: ResourceResolver = {
  dir: '/docs',
  file: '/docs/a.md',
  url: (path) => `pome-file://localhost/doc${path}`,
};

const fakeMath = async () => ({
  toMathML: (tex: string) => {
    if (tex.includes('\\bad')) throw new Error('Undefined control sequence');
    return `<math><mi>${tex}</mi></math>`;
  },
});

const DOC = [
  'Intro text.', // 1
  '', // 2
  '$$', // 3
  'x^2', // 4
  '$$', // 5
  '', // 6
  '| a | b |', // 7
  '|---|---|', // 8
  '| 1 | 2 |', // 9
  '', // 10
  'Last line.', // 11
].join('\n');

/** The blocks a render of `DOC` gives (keys as `pome-render`'s: content hashes). */
function renderOf(text: string): Block[] {
  const lines = text.split('\n');
  const out: Block[] = [];
  lines.forEach((l, i) => {
    if (l === '$$' && lines[i + 1] !== undefined && lines[i + 2] === '$$')
      out.push({
        key: `m-${lines[i + 1]}`,
        line: i + 1,
        end: i + 3,
        html: `<div class="math" data-math="display">${lines[i + 1]}\n</div>`,
      });
    if (l.startsWith('| a'))
      out.push({
        key: `t-${lines[i + 2]}`,
        line: i + 1,
        end: i + 3,
        html: `<div class="table"><div class="table-wrap"><table><tr><td>${lines[i + 2]}</td></tr></table></div></div>`,
      });
  });
  return out;
}

function richView(doc: string, cursor = 0, o: Partial<RichOptions> = {}): EditorView {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      markdownSupport(),
      richExtension(richOptions({ engines: { math: fakeMath }, ...o })),
    ],
  });
  return new EditorView({ state: parsed(state), parent: document.body });
}

const render = (view: EditorView, text = view.state.doc.toString()): void =>
  applyRender(view, text, renderOf(text), res);

const widgets = (view: EditorView): HTMLElement[] => [
  ...view.contentDOM.querySelectorAll<HTMLElement>('.cm-rich-block'),
];
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** The source text shown (lines only, not the widgets). */
const lines = (view: EditorView): string =>
  [...view.contentDOM.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n');

describe('placeBlocks (same-source rule, Rich §2)', () => {
  const blocks = renderOf(DOC);

  it('places every replaced block of an unchanged text', () => {
    const placed = placeBlocks(DOC, blocks, DOC);
    expect(placed.map((b) => [b.kind, DOC.slice(b.from, b.to)])).toEqual([
      ['math', '$$\nx^2\n$$'],
      ['table', '| a | b |\n|---|---|\n| 1 | 2 |'],
    ]);
  });

  it('shifts blocks after an edit above them, drops the edited one', () => {
    const above = `New line.\n${DOC}`;
    const shifted = placeBlocks(DOC, blocks, above);
    expect(shifted.map((b) => above.slice(b.from, b.to).split('\n')[0])).toEqual([
      '$$',
      '| a | b |',
    ]);
    const inside = DOC.replace('x^2', 'x^3');
    const kept = placeBlocks(DOC, blocks, inside);
    expect(kept.map((b) => b.kind)).toEqual(['table']);
    // Typing at the end of a block's last line changes it too.
    const after = DOC.replace('| 1 | 2 |', '| 1 | 2 | 3');
    expect(placeBlocks(DOC, blocks, after).map((b) => b.kind)).toEqual(['math']);
  });

  it('draws raw HTML as HTML whatever classes it forges', () => {
    expect(kindOf('<div class="math">x</div>', '<div class="math">x</div>', 3)).toBe('html');
    expect(kindOf('$$', '<div class="math" data-math="display">x</div>', 3)).toBe('math');
    expect(
      kindOf('```mermaid', '<div class="mermaid"><pre class="mermaid-src">a</pre></div>', 1),
    ).toBe('mermaid');
    expect(kindOf('---', '<details class="front-matter"><summary>x</summary></details>', 1)).toBe(
      'meta',
    );
    // A paragraph, a heading: drawn from the Lezer tree.
    expect(kindOf('Some text', '<p>Some text</p>', 1)).toBeNull();
  });
});

describe('Rich block widgets (Rich §5)', () => {
  it('replaces a block whose source the render saw, reveals it on a selection', async () => {
    const view = richView(DOC);
    expect(widgets(view)).toHaveLength(0); // no render yet: styled source
    render(view);
    await flush();
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['math', 'table']);
    expect(lines(view)).not.toContain('x^2');
    expect(widgets(view)[0]?.querySelector('math')?.textContent).toBe('x^2');
    // A cursor on the math lines: its source, and the drawn result under it.
    view.dispatch({ selection: { anchor: view.state.doc.line(4).from } });
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['table']);
    expect(lines(view)).toContain('x^2');
    expect(view.contentDOM.querySelector('.cm-rich-result math')).not.toBeNull();
    view.destroy();
  });

  it('an edited block stays source until the render saw it', async () => {
    const view = richView(DOC);
    render(view);
    const at = view.state.doc.line(4).to;
    view.dispatch({ changes: { from: at, insert: '+1' }, selection: { anchor: at + 2 } });
    view.dispatch({ selection: { anchor: 0 } });
    // Left, but not rendered yet: no stale widget.
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['table']);
    render(view);
    await flush();
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['math', 'table']);
    expect(widgets(view)[0]?.textContent).toBe('x^2+1');
    view.destroy();
  });

  it('a render of an older text places only the unchanged blocks', () => {
    const view = richView(DOC);
    const old = view.state.doc.toString();
    const at = view.state.doc.line(9).to;
    view.dispatch({ changes: { from: at, insert: ' 3 |' } });
    render(view, old);
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['math']);
    view.destroy();
  });

  it('keeps a widget’s DOM across renders and typing elsewhere', () => {
    const view = richView(DOC);
    render(view);
    const [math, table] = widgets(view);
    view.dispatch({ changes: { from: 5, insert: 'more ' }, selection: { anchor: 10 } });
    render(view);
    view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } });
    const [math2, table2] = widgets(view);
    expect(math2).toBe(math);
    expect(table2).toBe(table);
    view.destroy();
  });

  it('above the large-file threshold, complex blocks stay source', () => {
    const view = richView(DOC, 0, { largeFile: 10 });
    render(view);
    expect(widgets(view)).toHaveLength(0);
    expect(lines(view)).toContain('x^2');
    view.destroy();
  });

  it('`↓` / `↑` enter the first / last source line of a replaced block', () => {
    const view = richView(DOC, 1);
    render(view);
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from } });
    const key = (k: string): void => {
      view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    };
    key('ArrowDown');
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(3);
    // Revealed: every line of it reachable, then out past the bottom.
    expect(widgets(view).map((w) => w.dataset.kind)).toEqual(['table']);
    view.dispatch({ selection: { anchor: view.state.doc.line(10).from } });
    key('ArrowUp');
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(9);
    view.destroy();
  });

  it('a click on a widget puts the cursor at its block’s start', () => {
    const view = richView(DOC);
    render(view);
    const table = widgets(view)[1];
    table?.dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true }));
    // A table: the block's start, clamped into its first cell (the grid, step 35).
    expect(view.state.selection.main.head).toBe(view.state.doc.line(7).from + 2);
    view.destroy();
  });

  it('a click on a drawn table cell puts the cursor in that cell (the grid, §6)', () => {
    const view = richView(DOC);
    applyRender(
      view,
      DOC,
      [
        {
          key: 't',
          line: 7,
          end: 9,
          html: '<div class="table"><div class="table-wrap"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div></div>',
        },
      ],
      res,
    );
    const td = widgets(view)[0]?.querySelectorAll('td')[1];
    td?.dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true }));
    expect(view.state.selection.main.head).toBe(view.state.doc.line(9).from + 7);
    // The table is now the grid: pipes hidden, cells as boxes, the cell edited.
    const rows = view.contentDOM.querySelectorAll('.cm-rich-grow');
    expect(rows.length).toBe(2);
    expect(
      [...(rows[0]?.querySelectorAll('.cm-rich-cell') ?? [])].map((c) => c.textContent),
    ).toEqual([' a', ' b']);
    expect(rows[1]?.querySelector('.cm-rich-cell-active')?.getAttribute('aria-label')).toBe(
      'Table cell, row 2, column 2',
    );
    expect(view.contentDOM.textContent).not.toContain('|---|');
    view.destroy();
  });

  it('an emoji ending a grid cell is drawn in its cell, not out of the grid’s flow (§6)', async () => {
    const doc = '| a | b |\n|---|---|\n|:x:| :+1: |\n| c | d |';
    const emoji = async (names: string[]) => names.map((n) => (n === 'x' ? '❌' : '👍'));
    const view = richView(doc, doc.length - 3, { emoji });
    await flush();
    const cells = view.contentDOM.querySelectorAll('.cm-rich-grow')[1]?.children ?? [];
    const drawn = [...cells].filter((c) => c.classList.contains('cm-rich-cell'));
    expect(drawn.map((c) => c.querySelector('.cm-rich-emoji')?.textContent)).toEqual(['❌', '👍']);
    expect([...cells].some((c) => c.classList.contains('cm-rich-emoji'))).toBe(false);
    view.destroy();
  });

  it('a click on a linked image (README badge) never navigates; `Mod+Click` follows it', () => {
    const doc = '<p><a href="https://x.org"><img alt="b"></a></p>\n\nend';
    const followed: string[] = [];
    const view = richView(doc, doc.length, { followHref: (_v, href) => followed.push(href) });
    blockLinkNavigation(view.dom);
    applyRender(view, doc, [{ key: 'b1', line: 1, end: 1, html: doc.split('\n')[0] ?? '' }], res);
    const img = widgets(view)[0]?.querySelector('a[href] img');
    expect(img).toBeTruthy();
    for (const metaKey of [false, true]) {
      const init = { button: 0, detail: 1, bubbles: true, cancelable: true, metaKey };
      img?.dispatchEvent(new MouseEvent('mousedown', init));
      const click = new MouseEvent('click', init);
      img?.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
      expect(followed).toEqual(metaKey ? ['https://x.org'] : []);
    }
    view.destroy();
  });

  it('a click on a link inside a shadow root (diagram) never navigates', () => {
    const box = document.createElement('div');
    const holder = document.createElement('div');
    box.append(holder);
    document.body.append(box);
    const root = holder.attachShadow({ mode: 'open' });
    root.innerHTML = '<a href="https://x.org"><b>x</b></a>';
    blockLinkNavigation(box);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    root.querySelector('b')?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    box.remove();
  });

  it('a click on a `<details>` summary toggles it, keeps the cursor, stays open', () => {
    const doc = '<details>\n<summary>More</summary>\n\nBody.\n\n</details>\n\nend';
    const view = richView(doc, doc.length);
    const html = '<details><summary>More</summary><p>Body.</p></details>';
    applyRender(view, doc, [{ key: 'd1', line: 1, end: 6, html }], res);
    const summary = widgets(view)[0]?.querySelector('summary');
    const down = new MouseEvent('mousedown', {
      button: 0,
      detail: 1,
      bubbles: true,
      cancelable: true,
    });
    summary?.dispatchEvent(down);
    // CodeMirror never sees it: no cursor move into the block (no reveal).
    expect(down.defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(doc.length);
    summary?.click();
    expect(widgets(view)[0]?.querySelector('details')?.open).toBe(true);
    // Reveal and back (a new widget, another key after an edit): still open.
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ selection: { anchor: doc.length } });
    applyRender(view, doc, [{ key: 'd2', line: 1, end: 6, html }], res);
    expect(widgets(view)[0]?.querySelector('details')?.open).toBe(true);
    view.destroy();
  });
});

describe('Rich inline math and images (Rich §4)', () => {
  it('draws `$x$` as MathML, the source with a popup when touched', async () => {
    const doc = 'a $x_1$ b\n\nend';
    const view = richView(doc, doc.length);
    render(view);
    await flush(); // Temml loaded: the widgets draw themselves
    const line = (): Element | null => view.contentDOM.querySelector('.cm-line');
    expect(line()?.querySelector('.cm-rich-math math')?.textContent).toBe('x_1');
    expect(line()?.textContent).not.toContain('$');
    view.dispatch({ selection: { anchor: 4 } });
    expect(line()?.textContent).toContain('$x_1$');
    expect(line()?.querySelector('.cm-rich-math-popup math')).not.toBeNull();
    view.destroy();
  });

  it('shows a TeX error as muted source with the message', async () => {
    const view = richView('a $\\bad$ b\n\nend', 15);
    render(view);
    await flush();
    const m = view.contentDOM.querySelector<HTMLElement>('.cm-rich-math');
    expect(m?.classList.contains('math-error')).toBe(true);
    expect(m?.title).toBe('Undefined control sequence');
    view.destroy();
  });

  it('draws images from `pome-file://`, remote ones per the setting', () => {
    const doc = '![pic](img/a.png)\n\nText ![r](https://example.com/r.png) end\n\nx';
    const view = richView(doc, doc.length, { blockRemote: () => true });
    render(view);
    const imgs = view.contentDOM.querySelectorAll<HTMLElement>('.cm-rich-img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]?.classList.contains('cm-rich-img-block')).toBe(true);
    expect(imgs[0]?.querySelector('img')?.getAttribute('src')).toBe(
      'pome-file://localhost/doc/docs/img/a.png',
    );
    // Remote, blocked: no request, the Preview's action instead.
    expect(imgs[1]?.querySelector('img')).toBeNull();
    expect(imgs[1]?.querySelector('.cm-rich-remote')?.textContent).toBe('Load remote images');
    view.destroy();
  });
});

describe('Rich HTML blocks (Rich §10 security)', () => {
  it('holds back remote media, with the action to load them', () => {
    const doc = '<div><video></video></div>\n\nend';
    const view = richView(doc, doc.length, { blockRemote: () => true });
    const html =
      '<div><video poster="https://x.org/p.png"><source src="https://x.org/v.mp4"></video></div>';
    applyRender(view, doc, [{ key: 'h', line: 1, end: 1, html }], res);
    const w = widgets(view)[0];
    expect(w?.querySelector('[src], [poster]')).toBeNull();
    const b = w?.querySelector<HTMLElement>('video + .cm-rich-remote');
    expect(b?.title).toBe('https://x.org/v.mp4');
    view.destroy();
  });

  it('inserts only the render’s sanitized HTML, never the source', () => {
    const doc = '<div onclick="x()">\n<script>alert(1)</script>\n</div>\n\nend';
    const view = richView(doc, doc.length);
    // The render (ammonia) dropped the handler and the script.
    applyRender(view, doc, [{ key: 'h', line: 1, end: 3, html: '<div></div>' }], res);
    const w = widgets(view)[0];
    expect(w?.dataset.kind).toBe('html');
    expect(w?.innerHTML).toBe('<div></div>');
    expect(view.dom.querySelector('script')).toBeNull();
    view.destroy();
  });
});
