/**
 * Disables the webview's built-in shortcuts and gestures (EDITOR_SPEC §12):
 * reload, print, browser find, browser zoom, back / forward, context menu,
 * and following links (a page loaded in the window replaces the app).
 *
 * Keys are checked in the bubble phase on `window`, after the editor had its
 * turn: CodeMirror ignores events that are already `defaultPrevented`, so a
 * capture-phase guard would break editor bindings such as `Alt+←` (Windows).
 * Preventing the default there is still in time to stop the browser action.
 */

export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function isMac(platform: string = navigator.platform): boolean {
  return /Mac|iPhone|iPad/.test(platform);
}

/** True for a key combination the webview would act on by itself. */
export function isWebviewShortcut(e: KeyLike, mac: boolean): boolean {
  if (e.key === 'F5' || e.key === 'BrowserBack' || e.key === 'BrowserForward') return true;
  if (e.key === 'F12' || e.key === 'F7') return true; // devtools, caret browsing (WebView2)
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (mod && !e.altKey) {
    // Letters on the physical key too, so non-Latin layouts are covered.
    const letter = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
    if (['r', 'p', 'f', 'g'].includes(letter)) return true; // reload, print, find, find next
    if (['=', '+', '-', '0'].includes(e.key)) return true; // browser zoom
    if (mac && (e.key === '[' || e.key === ']')) return true; // back / forward
  }
  if (!mac && e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    return true; // back / forward
  }
  return false;
}

/**
 * Links drawn in the shell (the Rich view's HTML blocks) never navigate: a
 * `mousedown` handler can't stop that, the webview follows them on `click`.
 */
export function blockLinkNavigation(target: Window | HTMLElement): void {
  for (const type of ['click', 'auxclick'] as const) {
    target.addEventListener(type, (e) => {
      // The real target: diagrams are in shadow roots, which `e.target` hides.
      const t = e.composedPath()[0];
      // `a` without `[href]`: SVG links may use `xlink:href`.
      if (t instanceof Element && t.closest('a, area')) e.preventDefault();
    });
  }
}

export function installWebviewGuard(target: Window = window): void {
  const mac = isMac();
  target.addEventListener('keydown', (e) => {
    if (!e.defaultPrevented && isWebviewShortcut(e, mac)) e.preventDefault();
  });
  blockLinkNavigation(target);
  // App context menu comes later (§10); never the browser's.
  target.addEventListener('contextmenu', (e) => e.preventDefault());
  // Mouse buttons 4 / 5 = back / forward.
  for (const type of ['mousedown', 'mouseup', 'auxclick'] as const) {
    target.addEventListener(type, (e) => {
      if (e.button === 3 || e.button === 4) e.preventDefault();
    });
  }
  // Browser zoom (Mod+wheel, pinch); replaced by the app's UI zoom (§13.5).
  target.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    },
    { passive: false },
  );
}
