/**
 * The render pipeline for the Rich view (RICH_SPEC §2): the Preview's
 * debounce and scheduler (E §8), whole-document renders on a stream of its
 * own (a Preview of the same tab never supersedes it), results handed to
 * Rich only while the tab is shown in Rich. Nothing on the keystroke path:
 * a change only restarts the debounce. Above the large-file threshold
 * nothing is rendered (complex blocks stay source, §10).
 */
import type { Block } from '../bridge';
import { RenderScheduler } from '../render-scheduler';

/** Same as the Preview's (`preview.ts`). */
const DEBOUNCE_MS = 150;
const MAX_WAIT_MS = 500;

export interface RichRenderOptions {
  text: () => string;
  size: () => number;
  largeFile: number;
  /** A whole-document render (`null`: superseded). */
  render: (text: string) => Promise<{ blocks: Block[]; renderMs: number } | null>;
  /** A render of `text` to show (the tab is in Rich). */
  apply: (text: string, blocks: Block[]) => void;
  /** Shown in Rich and above the threshold (`true`), or not. */
  large: (on: boolean) => void;
  perfLog?: (line: string) => void;
}

export interface RichRender {
  changed: () => void;
  setActive: (active: boolean) => void;
  dispose: () => void;
}

interface Result {
  text: string;
  blocks: Block[];
  renderMs: number;
  ms: number;
}

export function createRichRender(o: RichRenderOptions): RichRender {
  let active = false;
  let stale = true;
  let last: Result | null = null;
  const large = (): boolean => o.size() > o.largeFile;
  const scheduler = new RenderScheduler<Result>({
    debounceMs: DEBOUNCE_MS,
    maxWaitMs: MAX_WAIT_MS,
    text: o.text,
    render: (text) => {
      const start = performance.now();
      return o
        .render(text)
        .then(
          (r) =>
            r && { text, blocks: r.blocks, renderMs: r.renderMs, ms: performance.now() - start },
        );
    },
    apply: (r, generation) => {
      last = r;
      if (!active) return;
      const start = performance.now();
      o.apply(r.text, r.blocks);
      o.perfLog?.(
        `rich render #${generation} · rust ${r.renderMs.toFixed(1)} ms · round trip ` +
          `${r.ms.toFixed(1)} ms · apply ${(performance.now() - start).toFixed(1)} ms`,
      );
    },
    fail: (error, generation) => console.error(`rich render #${generation} failed:`, error),
  });
  return {
    changed() {
      if (active && !large()) scheduler.changed();
      else stale = true;
      if (active) o.large(large());
    },
    setActive(a) {
      active = a;
      o.large(a && large());
      if (!a || large()) return;
      if (stale || !last) {
        stale = false;
        scheduler.flush();
      } else o.apply(last.text, last.blocks);
    },
    dispose() {
      active = false;
      scheduler.dispose();
      last = null;
    },
  };
}
