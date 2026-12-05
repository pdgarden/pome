/**
 * Search history (EDITOR_SPEC §5.5): one list per app, shared by the editor's
 * find panel and the preview's find (the shell owns it, the iframe reaches it
 * through the bridge), persisted in `state.json`. Most recent first.
 */

export const MAX_FIND_HISTORY = 50;

/** `query` moved to the front (an equal entry removed), capped. Empty queries are ignored. */
export function pushQuery(
  list: readonly string[],
  query: string,
  cap = MAX_FIND_HISTORY,
): string[] {
  if (!query) return [...list];
  return [query, ...list.filter((q) => q !== query)].slice(0, cap);
}

/**
 * `↑` / `↓` in a find field: `↑` goes to older entries, `↓` back to newer
 * ones and finally to the text typed before browsing (the draft). Created
 * when browsing starts; typing ends it.
 */
export class HistoryCursor {
  /** -1 = the draft. */
  private index = -1;

  constructor(
    private readonly list: readonly string[],
    private readonly draft: string,
  ) {}

  /** The older entry, or `null` at the end of the list. */
  up(): string | null {
    let i = this.index + 1;
    // The draft is often the newest entry already: skip what's on screen.
    while (i < this.list.length && this.list[i] === this.current()) i++;
    if (i >= this.list.length) return null;
    this.index = i;
    return this.list[i] ?? null;
  }

  /** The newer entry, the draft after the newest one, `null` when already on the draft. */
  down(): string | null {
    if (this.index < 0) return null;
    const shown = this.current();
    let i = this.index - 1;
    while (i >= 0 && this.list[i] === shown) i--;
    this.index = Math.max(i, -1);
    if (i >= 0) return this.list[i] ?? null;
    return this.draft === shown ? null : this.draft;
  }

  private current(): string {
    return this.index < 0 ? this.draft : (this.list[this.index] ?? '');
  }
}

/** Where the list lives: the shell's copy, read and written by both finds. */
export interface FindHistoryStore {
  list: () => readonly string[];
  add: (query: string) => void;
}
