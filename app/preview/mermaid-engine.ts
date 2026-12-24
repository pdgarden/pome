/**
 * Mermaid, behind the `MermaidEngine` interface (lazy chunk, see
 * `mermaid.ts`). `render` returns the SVG as a string (cached by the
 * feature); Mermaid lays it out in a temporary node of its own, so the
 * preview's boxes don't need to be visible.
 *
 * `securityLevel: 'strict'` (EDITOR_SPEC §7): no HTML labels, no click
 * callbacks, and Mermaid sanitizes the SVG; a diagram's `%%{init}%%`
 * directive can't change it (Mermaid's `secure` keys).
 */
import mermaid, { type MermaidConfig } from 'mermaid';
import type { Appearance } from '../src/theme';
import type { CustomPalette } from '../src/themes/colors';
import { mermaidVariables } from '../src/themes/mermaid';
import type { MermaidEngine, MermaidTheme } from './mermaid';

let current: MermaidTheme | null = null;

/** Mermaid's own theme, or `base` with the variables of a pome theme. */
function look(theme: MermaidTheme): MermaidConfig {
  if (theme === 'default' || theme === 'dark') return { theme };
  const [palette, appearance] = theme.split('-') as [CustomPalette, Appearance];
  return { theme: 'base', themeVariables: mermaidVariables(palette, appearance) };
}

function configure(theme: MermaidTheme): void {
  if (theme === current) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    ...look(theme),
    // Errors are shown by the preview (source + tooltip), not as Mermaid's
    // "bomb" diagram left in the page.
    suppressErrorRendering: true,
  });
  current = theme;
}

export const engine: MermaidEngine = {
  async render(id, source, theme) {
    configure(theme);
    try {
      const { svg } = await mermaid.render(id, source);
      return svg;
    } finally {
      // Mermaid's temporary nodes (left behind on some errors).
      for (const stale of [id, `d${id}`, `i${id}`]) document.getElementById(stale)?.remove();
    }
  },
};
