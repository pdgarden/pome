// Sizes a visual test page to its drawn content (P3): math and Mermaid are
// drawn after `show` / `load` and change the page's height (Mermaid source
// text → diagrams, TeX → MathML), code colors come with the parsed text, and CodeMirror only draws lines near its
// viewport (estimated heights elsewhere). So: wait for every block drawn and
// the fonts, wait for a height equal over two frames, set the viewport to it
// (up to the cap), and repeat until the viewport already fits.

/** Tallest page captured (CSS px): long READMEs are cut there. */
export const MAX_HEIGHT = 4000;
const WIDTH = 900;
/** The default viewport height (`playwright.config.mjs`): short pages keep it. */
const MIN_HEIGHT = 900;
const ROUNDS = 6;

/**
 * Waits until the page is drawn and its height stable, then makes the
 * viewport that height (at least the default 900 px). `editor`: measure
 * CodeMirror's content (it stretches to the viewport, so its `scrollHeight`
 * never shrinks back when estimated lines were too tall) instead of the
 * document; `root`: where math / diagrams live.
 */
export async function sizeToContent(page, { editor = false, root = '' } = {}) {
  for (let i = 0; i < ROUNDS; i++) {
    await page.waitForFunction(drawn, root);
    await page.evaluate(() => document.fonts.ready);
    const content = await stableHeight(page, editor);
    const height = Math.min(Math.max(content, MIN_HEIGHT), MAX_HEIGHT);
    if (page.viewportSize()?.height === height) return height;
    await page.setViewportSize({ width: WIDTH, height });
  }
  throw new Error(`page height not stable after ${ROUNDS} resizes`);
}

/** The text parsed (Rich), every math / Mermaid block under `root` drawn (or failed). */
function drawn(root) {
  const q = (sel) => [...document.querySelectorAll(`${root} ${sel}`.trim())];
  return (
    (!window.pomeRich || window.pomeRich.parsed()) &&
    !document.querySelector('.cm-rich-math-pending') &&
    q('.math[data-math]').every(
      (m) => m.dataset.drawn !== undefined || m.classList.contains('math-error'),
    ) &&
    q('div.mermaid').every((d) => /\b(drawn|failed|error)\b/.test(d.className))
  );
}

/** The content height once it has stayed the same over two frames. */
function stableHeight(page, editor) {
  return page.evaluate(
    (editor) =>
      new Promise((resolve) => {
        const read = () => {
          if (!editor) return document.documentElement.scrollHeight;
          // The last drawn child's bottom (a line, or CodeMirror's gap for
          // the lines not drawn) plus the content's bottom padding.
          const c = document.querySelector('.cm-content');
          const last = c?.lastElementChild;
          if (!c || !last) return 0;
          const pad = parseFloat(getComputedStyle(c).paddingBottom) || 0;
          return Math.round(
            last.getBoundingClientRect().bottom - c.getBoundingClientRect().top + pad,
          );
        };
        let last = -1;
        let same = 0;
        const tick = () => {
          const h = read();
          same = h === last ? same + 1 : 0;
          last = h;
          if (same >= 2) resolve(h);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    editor,
  );
}
