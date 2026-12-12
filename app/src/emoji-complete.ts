/**
 * Emoji popup (EDITOR_SPEC §5.3), loaded on the first `:` trigger
 * (`completion.ts`): the render's shortcode table, fetched once per window
 * from Rust (`emoji_list`, the `emojis` crate comrak uses), so the main
 * bundle holds no table. Accepting writes the shortcode (`:tada:`), never
 * the glyph: the render, Rich and GitHub draw it, the file stays ASCII.
 */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { invoke } from '@tauri-apps/api/core';
import { insertExcluded } from './plain-context';

/** `[shortcode, emoji]` pairs, in the table's order. */
export type EmojiTable = readonly (readonly [string, string])[];

/** Rows shown at most. */
export const MAX_ROWS = 50;

let table: Promise<EmojiTable> | null = null;

/** The table, fetched on first use; a failed fetch is tried again next time. */
function emojiTable(): Promise<EmojiTable> {
  table ??= invoke<EmojiTable>('emoji_list').catch((e: unknown) => {
    table = null;
    throw e;
  });
  return table;
}

export interface EmojiCompletion extends Completion {
  emojiGlyph: string;
  matched: readonly number[];
}

/**
 * Names starting with `query` first, then containing it; shorter first,
 * then alphabetical; at most `MAX_ROWS`.
 */
export function rankEmoji(entries: EmojiTable, query: string): (readonly [string, string])[] {
  const scored: { e: readonly [string, string]; at: number }[] = [];
  for (const e of entries) {
    const at = e[0].indexOf(query);
    if (at >= 0) scored.push({ e, at });
  }
  scored.sort(
    (a, b) =>
      Number(a.at > 0) - Number(b.at > 0) ||
      a.e[0].length - b.e[0].length ||
      (a.e[0] < b.e[0] ? -1 : a.e[0] > b.e[0] ? 1 : 0),
  );
  return scored.slice(0, MAX_ROWS).map((s) => s.e);
}

/** The popup's rows for `query` (without the `:`). */
export function emojiOptions(entries: EmojiTable, query: string): EmojiCompletion[] {
  return rankEmoji(entries, query).map(([name, glyph]) => {
    const at = name.indexOf(query) + 1; // after the label's `:`
    return {
      label: `:${name}:`,
      type: 'emoji',
      emojiGlyph: glyph,
      matched: [at, at + query.length],
    };
  });
}

export const getMatch = (c: Completion): readonly number[] => (c as EmojiCompletion).matched;

/** The source's lazy half: `from` = the `:`, `query` = what follows it. */
export async function completeEmoji(
  ctx: CompletionContext,
  from: number,
  query: string,
): Promise<CompletionResult | null> {
  if (insertExcluded(ctx.state, from)) return null;
  const entries = await emojiTable();
  if (ctx.aborted) return null;
  const options = emojiOptions(entries, query);
  return options.length ? { from, to: ctx.pos, options, filter: false, getMatch } : null;
}
