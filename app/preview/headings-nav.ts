/**
 * `j` / `k` (RENDERING_SPEC §16): next / previous h1–h3. Next = first heading
 * more than 30 px below the top, previous = last one above it; presses within
 * 800 ms chain from the last target, so fast presses don't stall while the
 * smooth scroll runs.
 */
import type { RenderInfo } from '../src/bridge';
import type { Feature, Page } from './page';
import { tocHeadings } from '../src/toc-tree';

const NEXT_BELOW = 30;
const PREVIOUS_ABOVE = -5;
export const CHAIN_MS = 800;

/** Index to jump to among headings with these tops (px from the view top), or -1. */
export function jumpIndex(tops: readonly number[], direction: 1 | -1): number {
  return direction > 0
    ? tops.findIndex((t) => t > NEXT_BELOW)
    : tops.findLastIndex((t) => t < PREVIOUS_ABOVE);
}

/** The jump logic, without the DOM (tests). */
export class Jumper {
  private last: { id: string; at: number } | null = null;

  /**
   * The heading id to scroll to, or `null` when there is none in that
   * direction. `tops` is only called when not chaining.
   */
  target(
    ids: readonly string[],
    tops: () => number[],
    direction: 1 | -1,
    now: number,
  ): string | null {
    const chained = this.last && now - this.last.at < CHAIN_MS ? ids.indexOf(this.last.id) : -1;
    const i = chained >= 0 ? chained + direction : jumpIndex(tops(), direction);
    const id = i >= 0 ? ids[i] : undefined;
    if (id === undefined) return null;
    this.last = { id, at: now };
    return id;
  }
}

export class HeadingNav implements Feature {
  private page!: Page;
  private ids: string[] = [];
  private readonly jumper = new Jumper();

  init(page: Page): void {
    this.page = page;
  }

  rendered(info: RenderInfo): void {
    this.ids = tocHeadings(info.headings).map((h) => h.id);
  }

  jump(direction: 1 | -1): void {
    const doc = this.page.doc;
    const tops = (): number[] =>
      this.ids.map((id) => doc.getElementById(id)?.getBoundingClientRect().top ?? NaN);
    const id = this.jumper.target(this.ids, tops, direction, performance.now());
    // Smooth unless the user prefers reduced motion (the page's CSS decides).
    if (id) doc.getElementById(id)?.scrollIntoView();
  }
}
