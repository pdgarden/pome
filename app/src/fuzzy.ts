/**
 * Fuzzy matching for the palette and quick picks (EDITOR_SPEC §10): the
 * query's characters in order (case-insensitive), scored to favor word
 * starts and contiguous runs, and penalize the characters skipped between
 * matches. One pass of dynamic programming per item
 * (query length × text length), fine for a few hundred titles per key.
 */

export interface FuzzyMatch {
  score: number;
  /** Indices in the text of the matched characters (for highlighting). */
  positions: number[];
}

const WORD_START = 8;
const TEXT_START = 4;
const CONTIGUOUS = 8;
/** Per character skipped between two matched characters. */
const GAP = 1;

function isWordStart(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text.charAt(i - 1);
  const c = text.charAt(i);
  if (/[\s\-_./:,()…‘’'"]/.test(prev)) return true;
  // camelCase / digits after letters
  return /[a-z]/.test(prev) && /[A-Z]/.test(c);
}

/** Best match of `query` in `text`, or `null` when it isn't a subsequence. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.replace(/\s+/g, '').toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();
  const n = t.length;
  const m = q.length;
  if (m > n) return null;
  // score[i][j]: best score with q[i] matched at t[j]; -Infinity if impossible.
  const score: Float64Array[] = [];
  const from: Int32Array[] = [];
  for (let i = 0; i < m; i++) {
    const row = new Float64Array(n).fill(-Infinity);
    const back = new Int32Array(n).fill(-1);
    let bestPrev = -Infinity;
    let bestPrevAt = -1;
    for (let j = i; j < n; j++) {
      // Best of the previous row strictly before j - 1 (a gap), kept as
      // `score + k` so that the gap penalty `j - k - 1` is applied below.
      if (i > 0 && j - 2 >= 0) {
        const p = (score[i - 1]?.[j - 2] ?? -Infinity) + (j - 2) * GAP;
        if (p > bestPrev) {
          bestPrev = p;
          bestPrevAt = j - 2;
        }
      }
      if (t[j] !== q[i]) continue;
      let base = 1;
      if (isWordStart(text, j)) base += WORD_START;
      if (j === 0) base += TEXT_START;
      if (i === 0) {
        row[j] = base;
        continue;
      }
      const adjacent = (score[i - 1]?.[j - 1] ?? -Infinity) + CONTIGUOUS;
      const gapped = bestPrev - (j - 1) * GAP;
      if (adjacent >= gapped && adjacent > -Infinity) {
        row[j] = base + adjacent;
        back[j] = j - 1;
      } else if (gapped > -Infinity) {
        row[j] = base + gapped;
        back[j] = bestPrevAt;
      }
    }
    score.push(row);
    from.push(back);
  }
  const last = score[m - 1] as Float64Array;
  let end = -1;
  let best = -Infinity;
  for (let j = 0; j < n; j++) {
    const v = last[j] ?? -Infinity;
    if (v > best) {
      best = v;
      end = j;
    }
  }
  if (end < 0) return null;
  const positions: number[] = [];
  for (let i = m - 1, j = end; i >= 0 && j >= 0; i--) {
    positions.push(j);
    j = from[i]?.[j] ?? -1;
  }
  positions.reverse();
  return { score: last[end] ?? 0, positions };
}

export interface Ranked<T> {
  item: T;
  match: FuzzyMatch;
}

/**
 * Items matching `query`, best score first, ties shorter label first (the
 * query covers more of it: "Insert…" before "Insert Line Above"), then
 * alphabetical. An empty query keeps the given order (recently used first).
 */
export function rank<T>(
  items: readonly T[],
  query: string,
  label: (item: T) => string,
): Ranked<T>[] {
  if (!query.trim()) return items.map((item) => ({ item, match: { score: 0, positions: [] } }));
  const out: Ranked<T>[] = [];
  for (const item of items) {
    const match = fuzzyMatch(query, label(item));
    if (match) out.push({ item, match });
  }
  return out.sort(
    (a, b) =>
      b.match.score - a.match.score ||
      label(a.item).length - label(b.item).length ||
      label(a.item).localeCompare(label(b.item)),
  );
}
