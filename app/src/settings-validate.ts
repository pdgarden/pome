/**
 * Checks the text of `settings.json` against the settings' JSON schema, with
 * the answers and the words of the Rust side (`parse` in `settings.rs`), plus
 * where each problem is. Nothing about a setting is known here: types, ranges
 * and messages all come from the schema. Both sides run the cases of
 * `src-tauri/tests/settings-cases.json`.
 */
import {
  isBlankText,
  parseJsonc,
  type Json,
  type JsonObject,
  type Member,
  type Problem,
} from './jsonc';
import type { SchemaProperty, SettingsSchema } from './settings-editor';

/** Every problem in `text`: one syntax error, or the wrong keys and values. */
export function validate(text: string, schema: SettingsSchema): Problem[] {
  if (isBlankText(text)) return [];
  const parsed = parseJsonc(text);
  if ('message' in parsed) return [parsed];
  const { root, at } = parsed;
  if (!(root.value instanceof Map)) {
    const message = 'the file must hold a JSON object `{ … }`';
    return [{ ...at(root), severity: 'error', message }];
  }
  const problems: Problem[] = [];
  for (const [key, m] of flatten('', root.value, schema)) {
    const p = property(schema, key);
    if (!p) {
      const message = `unknown setting "${key}"`;
      problems.push({ ...at({ from: m.keyFrom, to: m.keyTo }), severity: 'warning', message });
    } else if (!accepts(p, m.value)) {
      problems.push({
        ...at(m),
        severity: 'error',
        message: `"${key}": expected ${p['x-expected']}, got ${show(m.value)}; using ${JSON.stringify(p.default)}`,
      });
    }
  }
  return problems;
}

export interface SettingAt {
  key: string;
  /** The key in the text, quotes included. */
  from: number;
  to: number;
  /** Its value is wrong: the default is used. */
  invalid: boolean;
}

/**
 * The value of `key` in `text`: the one that counts, or the last wrong one if
 * no other does. `null` if the key isn't there or the text can't be parsed.
 */
export function valueRange(
  text: string,
  key: string,
  schema: SettingsSchema,
): { from: number; to: number } | null {
  const parsed = parseJsonc(text);
  if ('message' in parsed || !(parsed.root.value instanceof Map)) return null;
  const p = property(schema, key);
  const found = [...flatten('', parsed.root.value, schema)].flatMap(([k, m]) =>
    k === key ? [m] : [],
  );
  const m = found.findLast((x) => p && accepts(p, x.value)) ?? found.at(-1);
  return m ? parsed.at(m) : null;
}

/** The known setting whose key is at `pos` (hover). */
export function settingAt(text: string, pos: number, schema: SettingsSchema): SettingAt | null {
  const parsed = parseJsonc(text);
  if ('message' in parsed) return settingOnLine(text, pos, schema);
  const { root, at, byteAt } = parsed;
  if (!(root.value instanceof Map)) return null;
  const byte = byteAt(pos);
  for (const [key, m] of flatten('', root.value, schema)) {
    if (byte < m.keyFrom || byte > m.keyTo) continue;
    const p = property(schema, key);
    return p
      ? { key, ...at({ from: m.keyFrom, to: m.keyTo }), invalid: !accepts(p, m.value) }
      : null;
  }
  return null;
}

/** The same from the line alone, while the file has a syntax error. */
function settingOnLine(text: string, pos: number, schema: SettingsSchema): SettingAt | null {
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  const line = text.slice(start).split('\n', 1)[0] ?? '';
  for (const m of line.matchAll(/"([\w.]+)"(?=\s*:)/g)) {
    const from = start + m.index;
    const to = from + m[0].length;
    const key = m[1] ?? '';
    if (pos >= from && pos <= to && property(schema, key)) return { key, from, to, invalid: false };
  }
  return null;
}

function property(schema: SettingsSchema, key: string): SchemaProperty | undefined {
  return Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
}

/**
 * `{"editor": {"fontSize": 14}}` → `editor.fontSize`; a known key whose value
 * is an object stays as is; `$schema` is skipped, and so is a group with
 * nothing in it (`"preview": {}`, left by a reset).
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
    else if (!(m.value instanceof Map && !m.value.size && isGroup(schema, key))) yield [key, m];
  }
}

/** `key` starts the dotted name of some settings (`preview`). */
const isGroup = (schema: SettingsSchema, key: string): boolean =>
  Object.keys(schema.properties).some((k) => k.startsWith(`${key}.`));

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
        (!p.uniqueItems || new Set(v.map((x) => x.value)).size === v.length) &&
        (!items || v.every((x) => accepts(items, x.value)))
      );
    }
    default:
      return true;
  }
}

/** A value in a message, as `show` in `settings.rs`: compact JSON. */
function show(v: Json): string {
  if (typeof v === 'number') return plainNumber(v);
  if (Array.isArray(v)) return `[${v.map((x) => show(x.value)).join(',')}]`;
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
