/**
 * Fuzzy matching of file paths for Quick Open (EDITOR_SPEC §4.3): the
 * palette's scoring (`fuzzy.ts`: word starts, contiguous runs, skipped
 * characters) adapted to paths — `/` is a word separator like `_` `-` `.`,
 * and characters matched in the **file name** score more, so `edspec`
 * ranks `EDITOR_SPEC.md` above `docs/editor/spec.md`.
 *
 * Built for up to 50 000 paths per keystroke (< one frame): lowercase paths
 * precomputed, a subsequence check before any scoring, one dynamic
 * programming pass in reused buffers, only the best `limit` kept (no full
 * sort), and a query that extends the previous one only re-checks the
 * previous matches.
 */
import type { FuzzyMatch } from './fuzzy';

export interface PathEntry {
  /** Relative path, `/`-separated. */
  path: string;
  lower: string;
  /** Index of the file name's first character. */
  nameStart: number;
}

export function pathEntry(path: string): PathEntry {
  return { path, lower: path.toLowerCase(), nameStart: path.lastIndexOf('/') + 1 };
}

const WORD_START = 8;
const TEXT_START = 4;
const CONTIGUOUS = 8;
const IN_NAME = 2;
/** The whole query matched in the file name. */
const ALL_IN_NAME = 4;
const GAP = 1;

const SEPARATORS = new Set(['/', '\\', '_', '-', '.', ' ', '(', ')', '[', ']', ',', '@', '+']);

function isWordStart(path: string, i: number): boolean {
  if (i === 0) return true;
  const prev = path.charAt(i - 1);
  if (SEPARATORS.has(prev)) return true;
  const c = path.charCodeAt(i);
  const p = path.charCodeAt(i - 1);
  // camelCase, and a digit after a letter.
  const lowerPrev = p >= 97 && p <= 122;
  return (lowerPrev && c >= 65 && c <= 90) || (lowerPrev && c >= 48 && c <= 57);
}

let scoreBuf = new Float64Array(0);
let fromBuf = new Int32Array(0);
let loBuf = new Int32Array(64);
let hiBuf = new Int32Array(64);

/**
 * Best match of `q` (lowercase, no spaces) in `e`, or `null`. Row `i` of the
 * table (query character `i`) only spans the columns it can reach: from its
 * earliest greedy match to its latest one (matched from the end).
 */
export function matchPath(q: string, e: PathEntry): FuzzyMatch | null {
  const m = q.length;
  if (!m) return { score: 0, positions: [] };
  const t = e.lower;
  const n = t.length;
  if (m > n) return null;
  if (loBuf.length < m) {
    loBuf = new Int32Array(m * 2);
    hiBuf = new Int32Array(m * 2);
  }
  const lo = loBuf;
  const hi = hiBuf;
  let j = 0;
  for (let i = 0; i < m; i++) {
    j = t.indexOf(q.charAt(i), j);
    if (j < 0) return null;
    lo[i] = j++;
  }
  j = n - 1;
  for (let i = m - 1; i >= 0; i--) {
    j = t.lastIndexOf(q.charAt(i), j);
    hi[i] = j--;
  }
  if (scoreBuf.length < m * n) {
    scoreBuf = new Float64Array(m * n * 2);
    fromBuf = new Int32Array(m * n * 2);
  }
  const score = scoreBuf;
  const from = fromBuf;
  const NEG = -Infinity;
  for (let i = 0; i < m; i++) {
    const row = i * n;
    const prevRow = row - n;
    const qc = q.charCodeAt(i);
    const a = lo[i] as number;
    const b = hi[i] as number;
    const pa = i > 0 ? (lo[i - 1] as number) : 0;
    const pb = i > 0 ? (hi[i - 1] as number) : -1;
    let bestPrev = NEG;
    let bestPrevAt = -1;
    const consider = (k: number): void => {
      if (k < pa || k > pb) return;
      const p = (score[prevRow + k] as number) + k * GAP;
      if (p > bestPrev) {
        bestPrev = p;
        bestPrevAt = k;
      }
    };
    if (i > 0) for (let k = pa; k <= Math.min(a - 2, pb); k++) consider(k);
    for (let j = a; j <= b; j++) {
      score[row + j] = NEG;
      from[row + j] = -1;
      if (i > 0 && j >= 2) consider(j - 2);
      if (t.charCodeAt(j) !== qc) continue;
      let base = 1;
      if (isWordStart(e.path, j)) base += WORD_START;
      if (j === 0 || j === e.nameStart) base += TEXT_START;
      if (j >= e.nameStart) base += IN_NAME;
      if (i === 0) {
        score[row + j] = base;
        continue;
      }
      const adj = j - 1 >= pa && j - 1 <= pb ? (score[prevRow + j - 1] as number) : NEG;
      const adjacent = adj + CONTIGUOUS;
      const gapped = bestPrev - (j - 1) * GAP;
      if (adj > NEG && adjacent >= gapped) {
        score[row + j] = base + adjacent;
        from[row + j] = j - 1;
      } else if (gapped > NEG) {
        score[row + j] = base + gapped;
        from[row + j] = bestPrevAt;
      }
    }
  }
  const last = (m - 1) * n;
  let end = -1;
  let best = NEG;
  for (let j = lo[m - 1] as number; j <= (hi[m - 1] as number); j++) {
    const v = score[last + j] as number;
    if (v > best) {
      best = v;
      end = j;
    }
  }
  if (end < 0) return null;
  const positions = new Array<number>(m);
  for (let i = m - 1, j = end; i >= 0; i--) {
    positions[i] = j;
    j = from[i * n + j] as number;
  }
  if ((positions[0] as number) >= e.nameStart) best += ALL_IN_NAME;
  return { score: best, positions };
}

export interface PathHit {
  entry: PathEntry;
  match: FuzzyMatch;
}

/** Better first: score, then shorter path, then alphabetical. */
function better(a: PathHit, b: PathHit): number {
  return (
    b.match.score - a.match.score ||
    a.entry.path.length - b.entry.path.length ||
    (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0)
  );
}

/** The query as matched: lowercase, no whitespace. */
export function normalizeQuery(query: string): string {
  return query.replace(/\s+/g, '').toLowerCase();
}

/**
 * Filters paths per keystroke: the best `limit` matches, best first. Keeps
 * the previous query's matching entries, so typing one more character only
 * re-checks those.
 */
export class PathFilter {
  private entries: PathEntry[] = [];
  private lastQuery = '';
  private lastMatching: PathEntry[] | null = null;

  /** All paths (replaces the list). */
  set(paths: readonly string[]): void {
    this.entries = paths.map(pathEntry);
    this.lastMatching = null;
  }

  /** More paths (streamed from the walk). */
  add(paths: readonly string[]): void {
    for (const p of paths) this.entries.push(pathEntry(p));
    this.lastMatching = null;
  }

  get size(): number {
    return this.entries.length;
  }

  all(): readonly PathEntry[] {
    return this.entries;
  }

  filter(query: string, limit: number): PathHit[] {
    const q = normalizeQuery(query);
    if (!q) return [];
    const pool =
      this.lastMatching && this.lastQuery && q.startsWith(this.lastQuery)
        ? this.lastMatching
        : this.entries;
    const matching: PathEntry[] = [];
    // The best `limit`, kept sorted (worst last): an insertion only when it
    // beats the worst one.
    const top: PathHit[] = [];
    for (const entry of pool) {
      const match = matchPath(q, entry);
      if (!match) continue;
      matching.push(entry);
      const hit = { entry, match };
      if (top.length === limit && better(hit, top[limit - 1] as PathHit) >= 0) continue;
      let lo = 0;
      let hi = top.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (better(top[mid] as PathHit, hit) <= 0) lo = mid + 1;
        else hi = mid;
      }
      top.splice(lo, 0, hit);
      if (top.length > limit) top.pop();
    }
    this.lastQuery = q;
    this.lastMatching = matching;
    return top;
  }
}
