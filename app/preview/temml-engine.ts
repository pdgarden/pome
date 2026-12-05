/**
 * Temml, behind the `MathEngine` interface (lazy chunk, see `math.ts`). Its
 * local-fonts stylesheet comes with the chunk (with the small `Temml.woff2`
 * script font, bundled: no font CDN); MathML itself is drawn by WebKit.
 */
import temml from 'temml';
import 'temml/dist/Temml-Local.css';
import type { MathEngine } from './math';

export const engine: MathEngine = {
  toMathML: (tex, display) =>
    temml.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      // No `\href`, `\url`, `\htmlClass`… from documents.
      trust: false,
      // A fresh table per formula: `\gdef` in one formula never leaks into another.
      macros: {},
    }),
};
