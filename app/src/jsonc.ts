/**
 * JSON with comments and trailing commas (`settings.json`, `keybindings.json`),
 * with where every key and value is. Follows `jsonc.rs` and `serde_json` on
 * UTF-8 bytes, as they do: same syntax errors, same line and column.
 */

export interface Problem {
  /** Range in the text (UTF-16 offsets, as the editor's). */
  from: number;
  to: number;
  severity: 'error' | 'warning';
  message: string;
}

/** A JSON value; lists and objects keep where their parts are, objects their order. */
export type Json = null | boolean | number | string | Node[] | JsonObject;
export type JsonObject = Map<string, Member>;

/** A value and where it is, in bytes. */
export interface Node {
  value: Json;
  from: number;
  to: number;
}

export interface Member extends Node {
  keyFrom: number;
  keyTo: number;
}

/** A range in bytes (`Node`) → a range in the text. */
type Locate = (range: { from: number; to: number }) => { from: number; to: number };

export interface Parsed {
  root: Node;
  at: Locate;
  /** The byte offset of a position in the text. */
  byteAt: (pos: number) => number;
}

/** No JSON at all: an empty file is valid. */
export const isBlankText = (text: string): boolean => /^\p{White_Space}*$/u.test(text);

/** The value in `text`, or its syntax error. */
export function parseJsonc(text: string): Parsed | Problem {
  const bytes = new TextEncoder().encode(text);
  const at: Locate = ({ from, to }) => ({
    from: charOffset(bytes, from),
    to: charOffset(bytes, to),
  });
  try {
    return {
      root: new Parser(strip(bytes)).document(),
      at,
      byteAt: (pos) => new TextEncoder().encode(text.slice(0, pos)).length,
    };
  } catch (e) {
    if (!(e instanceof SyntaxProblem)) throw e;
    const [line, column] = position(bytes, e.end);
    const [from, to] = visible(bytes, e.end);
    return {
      ...at({ from, to }),
      severity: 'error',
      message: `syntax error line ${line}, column ${column}: ${e.message}`,
    };
  }
}

// Positions -----------------------------------------------------------------

/** UTF-16 offset of a byte offset (of the character it falls in). */
function charOffset(b: Uint8Array, offset: number): number {
  let i = offset;
  while (((b[i] ?? 0) & 0xc0) === 0x80) i--;
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(b.subarray(0, i)).length;
}

/** Line and column (in bytes) as `serde_json` counts them. */
function position(b: Uint8Array, end: number): [line: number, column: number] {
  let line = 1;
  let start = 0;
  for (let i = 0; i < end; i++)
    if (b[i] === NEWLINE) {
      line++;
      start = i + 1;
    }
  return [line, end - start];
}

/** The character ending at `end`, or the last one before it that shows. */
function visible(b: Uint8Array, end: number): [from: number, to: number] {
  let from = Math.max(0, end - 1);
  while (from > 0 && isBlank(b[from])) from--;
  while (((b[from] ?? 0) & 0xc0) === 0x80) from--;
  let to = from + 1;
  while (((b[to] ?? 0) & 0xc0) === 0x80) to++;
  return [from, Math.min(to, b.length)];
}

// Comments and trailing commas (`strip` in `jsonc.rs`) ------------------------

const code = (c: string): number => c.charCodeAt(0);
const NEWLINE = code('\n');
const RETURN = code('\r');
const SPACE = code(' ');
const QUOTE = code('"');
const BACKSLASH = code('\\');
const SLASH = code('/');
const STAR = code('*');
const COMMA = code(',');
const COLON = code(':');
const OPEN_LIST = code('[');
const CLOSE_LIST = code(']');
const OPEN_OBJECT = code('{');
const CLOSE_OBJECT = code('}');
const MINUS = code('-');
const PLUS = code('+');
const DOT = code('.');
const ZERO = code('0');

const isDigit = (c: number | undefined): boolean => c !== undefined && c >= ZERO && c <= ZERO + 9;
const isExponent = (c: number | undefined): boolean => c === code('e') || c === code('E');

/** Blank for JSON: space, tab, newline, return. */
const isBlank = (c: number | undefined): boolean =>
  c === SPACE || c === 9 || c === NEWLINE || c === RETURN;

/** Comments and trailing commas replaced by spaces, at the same offsets. */
function strip(bytes: Uint8Array): Uint8Array {
  const b = bytes.slice();
  for (let i = 0; i < b.length;) {
    if (b[i] === QUOTE) i = stringEnd(b, i);
    else if (b[i] === SLASH && b[i + 1] === SLASH)
      while (i < b.length && b[i] !== NEWLINE) b[i++] = SPACE;
    else if (b[i] === SLASH && b[i + 1] === STAR) {
      let end = i + 2;
      while (end < b.length && !(b[end] === STAR && b[end + 1] === SLASH)) end++;
      end = Math.min(end + 2, b.length);
      for (; i < end; i++) if (b[i] !== NEWLINE && b[i] !== RETURN) b[i] = SPACE;
    } else i++;
  }
  for (let i = 0; i < b.length;) {
    if (b[i] === QUOTE) {
      i = stringEnd(b, i);
      continue;
    }
    if (b[i] === COMMA) {
      let next = i + 1;
      while (isBlank(b[next]) || b[next] === 12) next++; // form feed: as Rust
      if (b[next] === CLOSE_OBJECT || b[next] === CLOSE_LIST) b[i] = SPACE;
    }
    i++;
  }
  return b;
}

/** Index just past the string starting at `start`. */
function stringEnd(b: Uint8Array, start: number): number {
  for (let i = start + 1; i < b.length; i++) {
    if (b[i] === BACKSLASH) i++;
    else if (b[i] === QUOTE) return i + 1;
  }
  return b.length;
}

// JSON (`serde_json`: same messages, same positions) --------------------------

/** `end`: the offset just past the character the error is on. */
class SyntaxProblem extends Error {
  constructor(
    message: string,
    readonly end: number,
  ) {
    super(message);
  }
}

const MAX_DEPTH = 128;
const MAX_EXPONENT = 2 ** 31 - 1;

const ESCAPES: Record<string, string> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

class Parser {
  private i = 0;
  private depth = MAX_DEPTH;
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: true });

  constructor(private readonly b: Uint8Array) {}

  document(): Node {
    const root = this.node();
    if (this.peek() !== undefined) this.failNext('trailing characters');
    return root;
  }

  /** An error on the last character read. */
  private fail(message: string): never {
    throw new SyntaxProblem(message, this.i);
  }

  /** An error on the next character (the last one at the end of the text). */
  private failNext(message: string): never {
    throw new SyntaxProblem(message, Math.min(this.b.length, this.i + 1));
  }

  /** The next character that isn't blank. */
  private peek(): number | undefined {
    while (isBlank(this.b[this.i])) this.i++;
    return this.b[this.i];
  }

  private node(): Node {
    const c = this.peek();
    const from = this.i;
    return { value: this.value(c), from, to: this.i };
  }

  private value(c: number | undefined): Json {
    if (c === undefined) this.failNext('EOF while parsing a value');
    if (c === QUOTE) return this.string();
    if (c === MINUS || isDigit(c)) return this.number();
    if (c === OPEN_LIST || c === OPEN_OBJECT) {
      if (--this.depth === 0) this.failNext('recursion limit exceeded');
      this.i++;
      const v = c === OPEN_LIST ? this.list() : this.object();
      this.depth++;
      return v;
    }
    if (c === code('t')) return this.word('true', true);
    if (c === code('f')) return this.word('false', false);
    if (c === code('n')) return this.word('null', null);
    return this.failNext('expected value');
  }

  private word<T>(word: string, value: T): T {
    this.i++;
    for (const c of word.slice(1)) {
      if (this.i >= this.b.length) this.fail('EOF while parsing a value');
      if (this.b[this.i++] !== code(c)) this.fail('expected ident');
    }
    return value;
  }

  private list(): Node[] {
    const out: Node[] = [];
    for (;;) {
      let c = this.peek();
      if (c === undefined) this.failNext('EOF while parsing a list');
      if (c === CLOSE_LIST) break;
      if (out.length) {
        if (c !== COMMA) this.failNext('expected `,` or `]`');
        this.i++;
        c = this.peek();
        if (c === undefined) this.failNext('EOF while parsing a value');
        if (c === CLOSE_LIST) this.failNext('trailing comma');
      }
      out.push(this.node());
    }
    this.i++;
    return out;
  }

  private object(): JsonObject {
    const out: JsonObject = new Map();
    for (let first = true; ; first = false) {
      let c = this.peek();
      if (c === undefined) this.failNext('EOF while parsing an object');
      if (c === CLOSE_OBJECT) break;
      if (!first) {
        if (c !== COMMA) this.failNext('expected `,` or `}`');
        this.i++;
        c = this.peek();
        if (c === undefined) this.failNext('EOF while parsing a value');
        if (c === CLOSE_OBJECT) this.failNext('trailing comma');
      }
      if (c !== QUOTE) this.failNext('key must be a string');
      const keyFrom = this.i;
      const key = this.string();
      const keyTo = this.i;
      c = this.peek();
      if (c === undefined) this.failNext('EOF while parsing an object');
      if (c !== COLON) this.failNext('expected `:`');
      this.i++;
      // A key given twice: the last value, at the place of the first.
      out.set(key, { ...this.node(), keyFrom, keyTo });
    }
    this.i++;
    return out;
  }

  private number(): number {
    const from = this.i;
    if (this.b[this.i] === MINUS) this.i++;
    if (this.i >= this.b.length) this.fail('EOF while parsing a value');
    const first = this.b[this.i++];
    if (!isDigit(first)) this.fail('invalid number');
    if (first === ZERO && isDigit(this.b[this.i])) this.failNext('invalid number');
    this.digits();
    if (this.b[this.i] === DOT) {
      this.i++;
      if (this.i >= this.b.length) this.failNext('EOF while parsing a value');
      if (!isDigit(this.b[this.i])) this.failNext('invalid number');
      this.digits();
    }
    const zero = !/[1-9]/.test(this.text(from, this.i));
    if (isExponent(this.b[this.i])) {
      this.i++;
      const negative = this.b[this.i] === MINUS;
      if (negative || this.b[this.i] === PLUS) this.i++;
      if (this.i >= this.b.length) this.fail('EOF while parsing a value');
      if (!isDigit(this.b[this.i++])) this.fail('invalid number');
      let exp = (this.b[this.i - 1] ?? ZERO) - ZERO;
      while (isDigit(this.b[this.i])) {
        exp = exp * 10 + (this.b[this.i++] ?? ZERO) - ZERO;
        if (exp > MAX_EXPONENT && !zero && !negative) this.fail('number out of range');
      }
    }
    const n = Number(this.text(from, this.i));
    if (!Number.isFinite(n)) this.fail('number out of range');
    return n;
  }

  private digits(): void {
    while (isDigit(this.b[this.i])) this.i++;
  }

  private text(from: number, to: number): string {
    return this.decoder.decode(this.b.subarray(from, to));
  }

  private string(): string {
    let out = '';
    let start = ++this.i;
    for (;;) {
      const c = this.b[this.i];
      if (c === undefined) this.fail('EOF while parsing a string');
      this.i++;
      if (c === QUOTE) return out + this.text(start, this.i - 1);
      if (c === BACKSLASH) {
        out += this.text(start, this.i - 1) + this.escape();
        start = this.i;
      } else if (c < SPACE)
        this.fail('control character (\\u0000-\\u001F) found while parsing a string');
    }
  }

  private escape(): string {
    const c = this.next();
    if (c !== code('u')) return ESCAPES[String.fromCharCode(c)] ?? this.fail('invalid escape');
    const lead = this.hex();
    if (lead < 0xd800 || lead > 0xdfff) return String.fromCharCode(lead);
    if (lead >= 0xdc00) this.fail('lone leading surrogate in hex escape');
    for (const expected of ['\\', 'u'])
      if (this.next() !== code(expected)) this.fail('unexpected end of hex escape');
    const trail = this.hex();
    if (trail < 0xdc00 || trail > 0xdfff) this.fail('lone leading surrogate in hex escape');
    return String.fromCharCode(lead, trail);
  }

  /** The next character of a string. */
  private next(): number {
    return this.b[this.i++] ?? this.eofInString();
  }

  private hex(): number {
    if (this.i + 4 > this.b.length) this.eofInString();
    const digits = this.text(this.i, (this.i += 4));
    return /^[\da-f]{4}$/i.test(digits) ? parseInt(digits, 16) : this.fail('invalid escape');
  }

  private eofInString(): never {
    this.i = this.b.length;
    return this.fail('EOF while parsing a string');
  }
}
