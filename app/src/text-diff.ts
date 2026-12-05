/**
 * Text diff for reloads from disk (EDITOR_SPEC §4.4, §5.2): turns "old text →
 * new text" into the smallest practical set of changes, so a reload is an
 * ordinary CodeMirror transaction: cursors, selections, folds and scroll are
 * mapped through it, and undo history survives.
 *
 * Common prefix / suffix first (the usual case: one edited region), then a
 * Myers line diff of the middle, each hunk trimmed to the characters that
 * differ. Past `maxEdits` differing lines, the middle is one replacement.
 */

export interface Change {
  from: number;
  to: number;
  insert: string;
}

const MAX_EDITS = 1000;

export function textChanges(a: string, b: string, maxEdits = MAX_EDITS): Change[] {
  if (a === b) return [];
  const p = commonPrefix(a, b, 0, 0);
  const s = commonSuffix(a, b, p, p);
  const aMid = a.slice(p, a.length - s);
  const bMid = b.slice(p, b.length - s);
  if (!aMid || !bMid) return [{ from: p, to: a.length - s, insert: bMid }];
  // Diff whole lines around the middle, so hunks align on line starts.
  // (`lastIndexOf` with a negative index still looks at index 0.)
  const start = p === 0 ? 0 : a.lastIndexOf('\n', p - 1) + 1;
  // Up to the end of the line where the common suffix starts (same in both).
  const nl = a.indexOf('\n', a.length - s);
  const aEnd = nl < 0 ? a.length : nl + 1;
  const bEnd = b.length - (a.length - aEnd);
  const aLines = splitLines(a.slice(start, aEnd));
  const bLines = splitLines(b.slice(start, bEnd));
  const hunks = diffLines(aLines, bLines, maxEdits);
  if (!hunks) return [trim(a, b, { from: p, to: a.length - s, insert: bMid }, p)];
  const aOff = offsets(aLines, start);
  const bOff = offsets(bLines, start);
  return hunks.map(([a0, a1, b0, b1]) =>
    trim(
      a,
      b,
      { from: aOff[a0] ?? 0, to: aOff[a1] ?? 0, insert: bLines.slice(b0, b1).join('') },
      bOff[b0] ?? 0,
    ),
  );
}

/** Narrows a change to the characters that actually differ. `bFrom` = where its insert sits in `b`. */
function trim(a: string, b: string, c: Change, bFrom: number): Change {
  const bTo = bFrom + c.insert.length;
  const pre = Math.min(commonPrefix(a, b, c.from, bFrom), c.to - c.from, c.insert.length);
  const maxSuf = Math.min(c.to - c.from - pre, c.insert.length - pre);
  let suf = 0;
  while (suf < maxSuf && a.charCodeAt(c.to - 1 - suf) === b.charCodeAt(bTo - 1 - suf)) suf++;
  return { from: c.from + pre, to: c.to - suf, insert: c.insert.slice(pre, c.insert.length - suf) };
}

function commonPrefix(a: string, b: string, i: number, j: number): number {
  let n = 0;
  const max = Math.min(a.length - i, b.length - j);
  while (n < max && a.charCodeAt(i + n) === b.charCodeAt(j + n)) n++;
  return n;
}

/** Common suffix, not reaching into the first `aMin` / `bMin` characters. */
function commonSuffix(a: string, b: string, aMin: number, bMin: number): number {
  let n = 0;
  const max = Math.min(a.length - aMin, b.length - bMin);
  while (n < max && a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n)) n++;
  return n;
}

/** Lines with their `\n`. */
function splitLines(s: string): string[] {
  return s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function offsets(lines: string[], base: number): number[] {
  const out = [base];
  for (const l of lines) out.push((out.at(-1) ?? 0) + l.length);
  return out;
}

/**
 * Myers O((N+M)·D) diff; hunks `[aStart, aEnd, bStart, bEnd]` in order, or
 * `null` when more than `maxD` lines differ.
 */
export function diffLines(
  a: string[],
  b: string[],
  maxD: number,
): [number, number, number, number][] | null {
  const n = a.length;
  const m = b.length;
  const off = maxD + 1;
  const v = new Int32Array(2 * off + 1);
  /** `trace[d]` = `v` for k ∈ [-d-1, d+1] before round d (index k + d + 1). */
  const trace: Int32Array[] = [];
  for (let d = 0; d <= maxD; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && (v[off + k - 1] ?? 0) < (v[off + k + 1] ?? 0))
          ? (v[off + k + 1] ?? 0)
          : (v[off + k - 1] ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return backtrack(trace, d, n, m);
    }
  }
  return null;
}

function backtrack(
  trace: Int32Array[],
  dEnd: number,
  n: number,
  m: number,
): [number, number, number, number][] {
  /** Edit steps, last first: [x, y] before the step, and whether it deletes. */
  const hunks: [number, number, number, number][] = [];
  let x = n;
  let y = m;
  for (let d = dEnd; d > 0; d--) {
    const t = trace[d] as Int32Array;
    const at = (k: number): number => t[k + d + 1] ?? 0;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
    }
    // One edit: (prevX, prevY) → (x, y).
    const last = hunks.at(-1);
    if (last && last[0] === x && last[2] === y) {
      last[0] = prevX;
      last[2] = prevY;
    } else hunks.push([prevX, x, prevY, y]);
    x = prevX;
    y = prevY;
  }
  return hunks.reverse();
}
