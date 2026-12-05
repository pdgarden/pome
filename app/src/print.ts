/**
 * Print the preview (RENDERING_SPEC §18). WKWebView prints a whole webview
 * and ignores `print()` inside an iframe; Tauri's `window.print()` asks the
 * native side to print the window's webview (`core:webview:allow-print`).
 * So the shell puts a light-theme copy of the preview's article in a shadow
 * root (`#print-root`, styles isolated both ways) and its print stylesheet
 * (`shell.css`) shows only that. Loaded on first use.
 */
import type { PreviewApi } from './bridge';

/** How long images of the copy may take to decode before printing anyway. */
const IMAGE_WAIT_MS = 2000;

let cleanup: (() => void) | null = null;

/** Waits for the copy's images (already in the cache: quick), at most `IMAGE_WAIT_MS`. */
async function imagesReady(root: ParentNode): Promise<void> {
  const decodes = [...root.querySelectorAll('img')].map((img) =>
    img.decode().catch(() => undefined),
  );
  if (!decodes.length) return;
  await Promise.race([Promise.all(decodes), new Promise((r) => setTimeout(r, IMAGE_WAIT_MS))]);
}

export async function printPreview(page: PreviewApi): Promise<void> {
  cleanup?.();
  const copy = await page.printCopy();
  const host = document.createElement('div');
  host.id = 'print-root';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = copy.css;
  shadow.append(style, copy.article);
  // `@font-face` rules only work at document level (Temml's math font).
  const fonts = document.createElement('style');
  fonts.textContent = copy.fonts;
  document.head.append(fonts);
  document.body.append(host);
  cleanup = () => {
    host.remove();
    fonts.remove();
    cleanup = null;
  };
  await imagesReady(copy.article);
  // The print sheet is modal and renders pages while it is open: the copy
  // stays until the next interaction with the window (or the next print).
  const done = (): void => {
    for (const t of ['pointerdown', 'keydown'] as const) window.removeEventListener(t, done, true);
    cleanup?.();
  };
  window.print();
  setTimeout(() => {
    for (const t of ['pointerdown', 'keydown'] as const) window.addEventListener(t, done, true);
  }, 1000);
}
