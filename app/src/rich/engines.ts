/**
 * Temml and Mermaid in the main window for the Rich view (RICH_SPEC §2,
 * §10): the Preview's lazy chunks (`preview/temml-engine.ts`,
 * `preview/mermaid-engine.ts`), loaded only when a Rich document needs them,
 * with the window's caches (`pomeApp.caches()`, the Preview's encodings: a
 * formula or diagram drawn by one is free for the other).
 */
import { type MathEngine, temmlEngine } from '../../preview/math';
import { type MermaidEngine, mermaidEngine, type MermaidTheme } from '../../preview/mermaid';
import type { PreviewCaches } from '../lru';

/** A result: MathML / SVG, or the error message (shown as a tooltip, as the Preview). */
export type Drawn = { html: string } | { error: string };

export interface EnginesOptions {
  caches: PreviewCaches;
  perfLog?: (line: string) => void;
  /** Engines (fakes in tests). */
  math?: () => Promise<MathEngine>;
  mermaid?: () => Promise<MermaidEngine>;
}

const decodeMath = (s: string): Drawn =>
  s.startsWith('h') ? { html: s.slice(1) } : { error: s.slice(1) };
const decodeSvg = (s: string): Drawn =>
  s.startsWith('s') ? { html: s.slice(1) } : { error: s.slice(1) };

export class Engines {
  private math: MathEngine | null = null;
  private mathLoading: Promise<MathEngine | null> | null = null;
  private readonly loadMath: () => Promise<MathEngine>;
  private readonly loadMermaid: () => Promise<MermaidEngine>;
  private mermaidChain: Promise<unknown> = Promise.resolve();
  private ids = 0;

  constructor(private readonly o: EnginesOptions) {
    this.loadMath = o.math ?? temmlEngine();
    this.loadMermaid = o.mermaid ?? mermaidEngine();
  }

  /**
   * A formula, now if Temml is loaded or the result cached; else `null`
   * and `ready` runs once Temml has loaded (the caller draws then).
   */
  tex(tex: string, display: boolean, ready?: () => void): Drawn | null {
    const key = `${display ? 'd' : 'i'}\u0000${tex}`;
    const hit = this.o.caches.math.get(key);
    if (hit !== undefined) return decodeMath(hit);
    if (!this.math) {
      void this.startMath().then((e) => e && ready?.());
      return null;
    }
    let r: Drawn;
    try {
      r = { html: this.math.toMathML(tex.trim(), display) };
    } catch (e) {
      r = { error: e instanceof Error ? e.message : String(e) };
    }
    this.o.caches.math.set(key, 'html' in r ? `h${r.html}` : `e${r.error}`);
    return r;
  }

  private startMath(): Promise<MathEngine | null> {
    const start = performance.now();
    return (this.mathLoading ??= this.loadMath().then(
      (e) => {
        this.math = e;
        this.o.perfLog?.(`rich · temml loaded in ${(performance.now() - start).toFixed(0)} ms`);
        return e;
      },
      (e: unknown) => {
        console.error('Temml failed to load:', e);
        this.mathLoading = null;
        return null;
      },
    ));
  }

  /** A cached diagram, or `undefined`. */
  cachedDiagram(source: string, theme: MermaidTheme): Drawn | undefined {
    const hit = this.o.caches.mermaid.get(`${theme}\u0000${source}`);
    return hit === undefined ? undefined : decodeSvg(hit);
  }

  /** A diagram (one at a time, as the Preview), cached by theme + source. */
  diagram(source: string, theme: MermaidTheme): Promise<Drawn> {
    const hit = this.cachedDiagram(source, theme);
    if (hit) return Promise.resolve(hit);
    const run = async (): Promise<Drawn> => {
      const again = this.cachedDiagram(source, theme);
      if (again) return again;
      let r: Drawn;
      try {
        const engine = await this.loadMermaid();
        r = { html: await engine.render(`pome-rich-mermaid-${++this.ids}`, source, theme) };
      } catch (e) {
        r = { error: e instanceof Error ? e.message : String(e) };
      }
      this.o.caches.mermaid.set(
        `${theme}\u0000${source}`,
        'html' in r ? `s${r.html}` : `e${r.error}`,
      );
      return r;
    };
    const next = this.mermaidChain.then(run, run);
    this.mermaidChain = next.catch(() => undefined);
    return next;
  }
}
