/**
 * Jump to source (EDITOR_SPEC §9), app side, pure: where a
 * `Mod+Click` in the preview puts the editor cursor. The preview sends the
 * clicked element's source lines and the clicked word; the word is found in
 * those lines by text matching (no column positions from the renderer).
 */

/** What the preview sends for a jump. */
export interface JumpRequest {
  /** Source lines of the clicked element (1-based, inclusive). */
  line: number;
  end: number;
  /** The clicked word (letters and digits only), `null` = block start. */
  word: string | null;
  /** Where the word's middle sits in the element's rendered text, 0–1. */
  fraction: number;
  /** Clicked table cell: its index in the row (the line is the row). */
  cell?: number;
}

const WORD = /[\p{L}\p{N}]/u;

/** A letter or digit at index `i` of `s` (`false` out of bounds). */
export function isWordChar(s: string, i: number): boolean {
  const c = s[i];
  return c !== undefined && WORD.test(c);
}

/**
 * Offset of `word` in `text` as a whole word (not inside a longer run of
 * letters / digits): case-sensitive first, then case-insensitive. With
 * several occurrences, the one whose middle is nearest `fraction` of the
 * text. `null` when it isn't there.
 */
export function findWord(text: string, word: string, fraction: number): number | null {
  if (!word) return null;
  for (const fold of [false, true]) {
    const hay = fold ? text.toLowerCase() : text;
    const needle = fold ? word.toLowerCase() : word;
    // Case folding that changes lengths (rare: `İ`) can't be mapped back.
    if (hay.length !== text.length) continue;
    let best: number | null = null;
    let bestDist = Infinity;
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
      if (isWordChar(text, i - 1) || isWordChar(text, i + needle.length)) continue;
      const dist = Math.abs((i + needle.length / 2) / Math.max(text.length, 1) - fraction);
      if (dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    }
    if (best !== null) return best;
  }
  return null;
}

/**
 * Offsets `[from, to)` of cell `index` in a table row's source line, split on
 * unescaped `|` (GFM: a pipe inside a cell, code spans included, is escaped);
 * an optional leading / trailing pipe opens / closes the row. `null` if the
 * row has fewer cells.
 */
export function tableCell(row: string, index: number): [number, number] | null {
  const pipes: number[] = [];
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\') i++;
    else if (row[i] === '|') pipes.push(i);
  }
  const bounds = [-1, ...pipes, row.length];
  // A leading pipe: nothing but spaces before it.
  if (pipes.length && row.slice(0, pipes[0]).trim() === '') bounds.shift();
  const from = bounds[index];
  const to = bounds[index + 1];
  if (from === undefined || to === undefined) return null;
  return [from + 1, to];
}

/** Cursor position of a jump: 1-based line, 0-based column. */
export interface JumpPosition {
  line: number;
  col: number;
  /** The word was found (else the start of the element's first line). */
  found: boolean;
}

/** Lines searched for the word at most (a huge block falls back to its start). */
const MAX_LINES = 5000;

/**
 * The cursor position for a jump: at the clicked word in the element's source
 * lines when it is found there, else at the start of its first line.
 *
 * @param lineText text of a source line (1-based)
 * @param lines line count of the document
 */
export function jumpPosition(
  lineText: (n: number) => string,
  lines: number,
  req: JumpRequest,
): JumpPosition {
  const clamp = (n: number): number => Math.min(Math.max(Math.round(n) || 1, 1), lines);
  const line = clamp(req.line);
  const end = Math.min(clamp(req.end), line + MAX_LINES);
  const start: JumpPosition = { line, col: 0, found: false };
  if (!req.word) return start;
  const rows: string[] = [];
  for (let n = line; n <= Math.max(end, line); n++) rows.push(lineText(n));
  const text = rows.join('\n');
  let from = 0;
  let to = text.length;
  if (req.cell !== undefined && rows.length === 1) {
    const r = tableCell(text, req.cell);
    if (r) [from, to] = r;
  }
  const hit = findWord(text.slice(from, to), req.word, req.fraction);
  if (hit === null) return start;
  // Back from an offset in `text` to a line and column.
  let off = from + hit;
  for (let i = 0; i < rows.length; i++) {
    const len = (rows[i] as string).length;
    if (off <= len) return { line: line + i, col: off, found: true };
    off -= len + 1;
  }
  return start;
}
