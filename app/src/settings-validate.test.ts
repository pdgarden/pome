import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SettingsSchema } from './settings-editor';
import { validate, valueRange } from './settings-validate';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(resolve('src-tauri/tests', name), 'utf8'));

/** The schema Rust generates (a Rust test keeps the file current). */
const schema = read('settings-schema.json') as SettingsSchema;

/** The cases shared with `settings.rs`; `at`: the text under the problem. */
const cases = read('settings-cases.json') as {
  name: string;
  text: string;
  problems: { key?: string; severity: string; message: string; at?: string }[];
}[];

describe('validate: cases shared with Rust', () => {
  it.each(cases)('$name', ({ text, problems }) => {
    const got = validate(text, schema);
    expect(got.map((p) => [p.severity, p.message])).toEqual(
      problems.map((p) => [p.severity, p.message]),
    );
    problems.forEach(({ at }, i) => {
      const p = got[i];
      if (p && at !== undefined) expect(text.slice(p.from, p.to)).toBe(at);
    });
  });

  it('covers every type of setting', () => {
    const wrong = new Set(cases.flatMap((c) => c.problems.map((p) => p.key)));
    const shape = (key: string) => {
      const p = schema.properties[key];
      return JSON.stringify([p?.type, !!p?.enum, p?.pattern, p?.items?.type, p?.items?.pattern]);
    };
    const covered = new Set([...wrong].filter((k) => k !== undefined).map(shape));
    const keys = Object.keys(schema.properties).filter((k) => k !== '$schema');
    expect(keys.filter((k) => !covered.has(shape(k)))).toEqual([]);
  });
});

describe('valueRange', () => {
  const at = (text: string, key: string) => {
    const r = valueRange(text, key, schema);
    return r && [r.from, text.slice(r.from, r.to)];
  };

  it('root, nested, wrong and absent values', () => {
    const text = '// 🎉\n{ "theme": 1, "editor": {\n "rulers": [80, /* é */ 100] }, "x": 2 }';
    expect(at(text, 'theme')).toEqual([text.indexOf('1,'), '1']);
    expect(at(text, 'editor.rulers')).toEqual([text.indexOf('[80'), '[80, /* é */ 100]']);
    expect(at(text, 'editor.fontSize')).toBeNull();
    expect(at('{ "theme": ', 'theme')).toBeNull();
    expect(at('', 'theme')).toBeNull();
  });

  it('written twice: the value that counts', () => {
    const twice = (a: string, b: string) =>
      at(`{ "editor": { "fontSize": ${a} }, "editor.fontSize": ${b} }`, 'editor.fontSize')?.[1];
    expect([twice('16', '18'), twice('16', '0'), twice('1', '0')]).toEqual(['18', '16', '0']);
  });
});

describe('validate: positions', () => {
  const under = (text: string) =>
    validate(text, schema).map((p) => [p.from, text.slice(p.from, p.to)]);

  it('points at the value or the key, several lines down', () => {
    const text = '// 🎉\n{\n  "preview": {\n    "toc": "no", // é\n    "tocs": true\n  }\n}\n';
    expect(under(text)).toEqual([
      [text.indexOf('"no"'), '"no"'],
      [text.indexOf('"tocs"'), '"tocs"'],
    ]);
  });

  it('a key given twice: the last one', () => {
    const text = '{ "theme": 1, "nope": 1, "theme": 1, "nope": 2 }';
    expect(under(text)).toEqual([
      [text.lastIndexOf('1'), '1'],
      [text.lastIndexOf('"nope"'), '"nope"'],
    ]);
  });

  it('a syntax error at the end of the text: the last character that shows', () => {
    const text = '{\n  "theme": "🎉\n\n';
    expect(under('{ "theme":\n\n')).toEqual([[9, ':']]);
    expect(under(text)).toEqual([[text.indexOf('🎉'), '🎉']]);
    expect(under('// c')).toEqual([[3, 'c']]);
  });

  it('nesting stops where Rust stops', () => {
    const nested = (n: number) => `{"a": ${'['.repeat(n)}${']'.repeat(n)}}`;
    expect(validate(nested(126), schema)[0]?.message).toBe('unknown setting "a"');
    expect(validate(nested(127), schema)[0]?.message).toContain('recursion limit exceeded');
  });
});
