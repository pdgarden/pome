/**
 * Find / replace matching (EDITOR_SPEC §5.5), pure functions on text: query
 * compilation per toggle (match case, whole word, regex), matches limited to
 * scope ranges ("in selection"), replacement text with `$1` / `$&` groups and
 * preserve case. The panel (`find-panel.ts`) applies them to the editor.
 */

export interface FindQuery {
  search: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  preserveCase: boolean;
  replace: string;
}

export const EMPTY_QUERY: FindQuery = {
  search: '',
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  preserveCase: false,
  replace: '',
};

/** A match, as document offsets (`from === to` for an empty regex match). */
export interface Match {
  from: number;
  to: number;
}

/** Counted and highlighted at most (the counter then says `N+`). */
export const MAX_MATCHES = 20_000;

export type Compiled = { re: RegExp } | { error: string } | null;

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The query as a global regular expression; `null` for an empty query,
 * `{ error }` for an invalid regex. Regex mode is multiline (`^` / `$` per
 * line); `u` only when the pattern uses Unicode escapes (`\p{L}`), since it
 * rejects common non-Unicode escapes (`\-`).
 */
export function compile(q: FindQuery): Compiled {
  if (!q.search) return null;
  const source = q.regex ? q.search : escapeRegExp(q.search);
  const unicode = q.regex && /\\[pP]\{|\\u\{/.test(q.search);
  const flags = `g${q.regex ? 'm' : ''}${q.caseSensitive ? '' : 'i'}${unicode ? 'u' : ''}`;
  try {
    return { re: new RegExp(source, flags) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const WORD = /[\p{L}\p{N}_]/u;
export const isWordChar = (c: string): boolean => WORD.test(c);

/** The match doesn't start or end inside a word (whole word toggle). */
function wholeWordAt(
  text: string,
  from: number,
  to: number,
  isWord: (c: string) => boolean,
): boolean {
  if (from === to) return false;
  const before = from > 0 ? (text[from - 1] ?? '') : '';
  const first = text[from] ?? '';
  const last = text[to - 1] ?? '';
  const after = text[to] ?? '';
  if (isWord(first) && before && isWord(before)) return false;
  if (isWord(last) && after && isWord(after)) return false;
  return true;
}

export interface FindResult {
  matches: Match[];
  /** More than `cap` matches: the list stops there. */
  capped: boolean;
}

/**
 * The matches of `re` in `text`, in order, each inside one of `scope` (sorted,
 * non-overlapping ranges; the whole text when `null`). Lookarounds see the
 * text outside the scope.
 */
export function findMatches(
  text: string,
  re: RegExp,
  o: { wholeWord?: boolean; isWord?: (c: string) => boolean } = {},
  scope: readonly Match[] | null = null,
  cap = MAX_MATCHES,
): FindResult {
  const isWord = o.isWord ?? isWordChar;
  const matches: Match[] = [];
  const ranges = scope ?? [{ from: 0, to: text.length }];
  const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  for (const range of ranges) {
    r.lastIndex = range.from;
    for (;;) {
      const m = r.exec(text);
      if (!m) break;
      const from = m.index;
      const to = from + m[0].length;
      if (to > range.to || from > range.to) break;
      if (!o.wholeWord || wholeWordAt(text, from, to, isWord)) {
        if (matches.length >= cap) return { matches, capped: true };
        matches.push({ from, to });
      }
      // Empty match: step over one code point, or the search never ends.
      if (to === from) {
        const c = text.codePointAt(from) ?? 0;
        r.lastIndex = from + (c > 0xffff ? 2 : 1);
      }
      if (r.lastIndex > range.to) break;
    }
  }
  return { matches, capped: false };
}

/** The regex match at exactly `from` (for its groups), or `null`. */
export function execAt(text: string, re: RegExp, from: number): RegExpExecArray | null {
  const flags = re.flags.replace('g', '');
  const r = new RegExp(re.source, flags.includes('y') ? flags : `${flags}y`);
  r.lastIndex = from;
  return r.exec(text);
}

/**
 * A regex replace template: `$&` / `$0` the match, `$1`…`$99` groups,
 * `$<name>` named groups, `$$` a dollar; `\n`, `\t`, `\\` escapes.
 */
export function expandReplacement(template: string, m: RegExpExecArray): string {
  let out = '';
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    const next = template[i + 1];
    if (c === '\\' && next !== undefined) {
      if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else if (next === '\\') out += '\\';
      else out += c + next;
      i++;
    } else if (c === '$' && next !== undefined) {
      if (next === '$') {
        out += '$';
        i++;
      } else if (next === '&') {
        out += m[0];
        i++;
      } else if (next === '<') {
        const end = template.indexOf('>', i + 2);
        const name = end > 0 ? template.slice(i + 2, end) : '';
        if (end > 0 && m.groups && name in m.groups) {
          out += m.groups[name] ?? '';
          i = end;
        } else out += c;
      } else if (/\d/.test(next)) {
        // Two digits when that group exists (`$12`), else one (`$1` + `2`).
        const two = template.slice(i + 1, i + 3);
        const n2 = /^\d\d$/.test(two) ? Number(two) : -1;
        const n = n2 > 0 && n2 < m.length ? n2 : Number(next);
        if (n < m.length) {
          out += m[n] ?? '';
          i += n === n2 ? 2 : 1;
        } else out += c;
      } else out += c;
    } else out += c;
  }
  return out;
}

const hasLetters = (s: string): boolean => s.toLowerCase() !== s.toUpperCase();

/**
 * Preserve case: the replacement takes the case pattern of the text it
 * replaces: `foo` → lower, `FOO` → upper, `Foo` → first letter upper, rest as
 * typed; anything else (mixed, no letters) as typed.
 */
export function preserveCase(original: string, replacement: string): string {
  if (!hasLetters(original)) return replacement;
  if (original === original.toLowerCase()) return replacement.toLowerCase();
  const first = [...original][0] ?? '';
  const rest = original.slice(first.length);
  // One capital letter alone (`F`) reads as Title case, not upper case.
  if (original === original.toUpperCase() && hasLetters(rest)) return replacement.toUpperCase();
  if (first === first.toUpperCase() && rest === rest.toLowerCase()) {
    const r0 = [...replacement][0] ?? '';
    return r0.toUpperCase() + replacement.slice(r0.length);
  }
  return replacement;
}

/** The text replacing `matched` (whose regex match is `m` in regex mode). */
export function replacementFor(q: FindQuery, matched: string, m: RegExpExecArray | null): string {
  const text = q.regex && m ? expandReplacement(q.replace, m) : q.replace;
  return q.preserveCase ? preserveCase(matched, text) : text;
}

/** Index of the match covering exactly `from`–`to`, or -1 (binary search). */
export function matchIndex(matches: readonly Match[], from: number, to: number): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((matches[mid] as Match).from < from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < matches.length && (matches[i] as Match).from === from; i++)
    if ((matches[i] as Match).to === to) return i;
  return -1;
}

/**
 * The match to go to from the selection `from`–`to`: forward, the first one
 * starting at or after `to` (after `from` for an empty one sitting there);
 * backward, the last one ending at or before `from` (before `to`). Wraps
 * around (`wrapped`); `-1` without matches.
 */
export function stepIndex(
  matches: readonly Match[],
  from: number,
  to: number,
  dir: 1 | -1,
): { index: number; wrapped: boolean } {
  const n = matches.length;
  if (!n) return { index: -1, wrapped: false };
  if (dir === 1) {
    for (let lo = 0, hi = n; ;) {
      if (lo >= hi) {
        // Skip an empty match at the cursor itself (it is the current one).
        let i = lo;
        while (
          i < n &&
          (matches[i] as Match).from === from &&
          from === to &&
          (matches[i] as Match).to === to
        )
          i++;
        return i < n ? { index: i, wrapped: false } : { index: 0, wrapped: true };
      }
      const mid = (lo + hi) >> 1;
      if ((matches[mid] as Match).from < to) lo = mid + 1;
      else hi = mid;
    }
  }
  for (let lo = 0, hi = n; ;) {
    if (lo >= hi) {
      let i = lo - 1;
      while (i >= 0 && (matches[i] as Match).to === to && (matches[i] as Match).from === from) i--;
      return i >= 0 ? { index: i, wrapped: false } : { index: n - 1, wrapped: true };
    }
    const mid = (lo + hi) >> 1;
    if ((matches[mid] as Match).to <= from) lo = mid + 1;
    else hi = mid;
  }
}

/** Counter text (§5.5): `n of N`, `? of N` off a match, `No results`, `Invalid regex`. */
export function counterText(
  compiled: Compiled,
  count: number,
  capped: boolean,
  current: number,
): string {
  if (compiled === null) return '';
  if ('error' in compiled) return 'Invalid regex';
  if (!count) return 'No results';
  const total = `${count}${capped ? '+' : ''}`;
  return `${current >= 0 ? current + 1 : '?'} of ${total}`;
}
