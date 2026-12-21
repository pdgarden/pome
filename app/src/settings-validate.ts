/**
 * Checks the text of `settings.json` against the settings' JSON schema, with
 * the answers and the words of the Rust side (`parse` in `settings.rs`), plus
 * where each problem is. Nothing about a setting is known here: types, ranges
 * and messages all come from the schema. Both sides run the cases of
 * `src-tauri/tests/settings-cases.json`.
 *
 * The parser follows `jsonc.rs` (comments, trailing commas) and `serde_json`
 * on UTF-8 bytes, as they do: same syntax errors, same line and column.
 */
import type { SchemaProperty, SettingsSchema } from './settings-editor';

export interface Problem {
  /** Range in the text (UTF-16 offsets, as the editor's). */
  from: number;
  to: number;
  severity: 'error' | 'warning';
  message: string;
}

/** A JSON value; objects as maps, which keep the order of their members. */
type Json = null | boolean | number | string | Json[] | JsonObject;
type JsonObject = Map<string, Member>;

/** A value and where it is, in bytes. */
interface Node {
  value: Json;
  from: number;
  to: number;
}

interface Member extends Node {
  keyFrom: number;
  keyTo: number;
}

/** Every problem in `text`: one syntax error, or the wrong keys and values. */
export function validate(text: string, schema: SettingsSchema): Problem[] {
  if (/^\p{White_Space}*$/u.test(text)) return [];
  const bytes = new TextEncoder().encode(text);
  const at = (from: number, to: number) => ({
    from: charOffset(bytes, from),
    to: charOffset(bytes, to),
  });
  let root: Node;
  try {
    root = new Parser(strip(bytes)).document();
  } catch (e) {
    if (!(e instanceof SyntaxProblem)) throw e;
    const [line, column] = position(bytes, e.end);
    return [
      {
        ...at(...visible(bytes, e.end)),
        severity: 'error',
        message: `syntax error line ${line}, column ${column}: ${e.message}`,
      },
    ];
  }
  if (!(root.value instanceof Map)) {
    const message = 'the file must hold a JSON object `{ … }`';
    return [{ ...at(root.from, root.to), severity: 'error', message }];
  }
  const problems: Problem[] = [];
  for (const [key, m] of flatten('', root.value, schema)) {
    const p = property(schema, key);
    if (!p) {
      const message = `unknown setting "${key}"`;
      problems.push({ ...at(m.keyFrom, m.keyTo), severity: 'warning', message });
    } else if (!accepts(p, m.value)) {
      problems.push({
        ...at(m.from, m.to),
        severity: 'error',
        message: `"${key}": expected ${p['x-expected']}, got ${show(m.value)}; using ${show(p.default as Json)}`,
      });
    }
  }
  return problems;
}

function property(schema: SettingsSchema, key: string): SchemaProperty | undefined {
  return Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
}

/**
 * `{"editor": {"fontSize": 14}}` → `editor.fontSize`; a known key whose value
 * is an object stays as is; `$schema` is skipped.
 */
function* flatten(
  prefix: string,
  obj: JsonObject,
  schema: SettingsSchema,
): Generator<[string, Member]> {
  for (const [k, m] of obj) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (key === '$schema') continue;
    if (m.value instanceof Map && m.value.size && !property(schema, key))
      yield* flatten(key, m.value, schema);
    else yield [key, m];
  }
}

/** `v` is valid for `p`: the JSON schema keywords `settings.rs` writes. */
function accepts(p: SchemaProperty, v: Json): boolean {
  switch (p.type) {
    case 'boolean':
      return typeof v === 'boolean';
    case 'number':
    case 'integer':
      return (
        typeof v === 'number' &&
        (p.type === 'number' || Number.isInteger(v)) &&
        v >= (p.minimum ?? -Infinity) &&
        v <= (p.maximum ?? Infinity)
      );
    case 'string':
      return (
        typeof v === 'string' &&
        (!p.enum || p.enum.includes(v)) &&
        [...v].length >= (p.minLength ?? 0) &&
        (p.pattern === undefined || new RegExp(p.pattern, 'u').test(v))
      );
    case 'array': {
      const { items } = p;
      return (
        Array.isArray(v) &&
        v.length >= (p.minItems ?? 0) &&
        (!p.uniqueItems || new Set(v).size === v.length) &&
        (!items || v.every((x) => accepts(items, x)))
      );
    }
    default:
      return true;
  }
}

/** A value in a message, as `show` in `settings.rs`: compact JSON. */
function show(v: Json): string {
  if (typeof v === 'number') return plainNumber(v);
  if (Array.isArray(v)) return `[${v.map(show).join(',')}]`;
  if (v instanceof Map)
    return `{${[...v].map(([k, m]) => `${JSON.stringify(k)}:${show(m.value)}`).join(',')}}`;
  return JSON.stringify(v);
}

/** The shortest digits of `n`, never with an exponent (as Rust prints it). */
function plainNumber(n: number): string {
  const [mantissa = '', exp = '0'] = Math.abs(n).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const point = Number(exp) + 1;
  const sign = n < 0 || Object.is(n, -0) ? '-' : '';
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits.padEnd(point, '0');
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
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

  private list(): Json[] {
    const out: Json[] = [];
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
      out.push(this.node().value);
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
