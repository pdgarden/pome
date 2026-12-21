/**
 * "Preferences: Change Setting…" (EDITOR_SPEC §11): every setting with its
 * value and description, from the schema, by section. `Enter` flips a boolean
 * in place, opens the values of an enum, or a field checked by the validator
 * for a number, a text or a list. Loaded on first use.
 */
import { fuzzyMatch, rank, type Ranked } from './fuzzy';
import { quickPick, type OpenPick, type QuickPickItem } from './quick-pick';
import type { SchemaProperty, SettingsSchema } from './settings-editor';
import { validate } from './settings-validate';

export interface ChangeSettingOptions {
  schema: () => Promise<SettingsSchema>;
  /** The values applied now. */
  values: () => Record<string, unknown>;
  /** Writes one setting to `settings.json`; rejects when it couldn't. */
  write: (key: string, value: unknown) => Promise<unknown>;
  onError: (e: unknown) => void;
  /** `settings.json` is open with unsaved changes. */
  unsaved?: { save: () => Promise<boolean>; show: () => void };
  /** Open: `applied` is to be called when settings were applied. */
  onOpen: (applied: () => void) => void;
  restoreFocus: () => void;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A value in a row: a text without its quotes, unless it is empty. */
function show(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
  return typeof v === 'string' && v ? v : JSON.stringify(v);
}

/** The rows, in the schema's order of sections; those changed say so. */
export function settingItems(
  schema: SettingsSchema,
  values: Record<string, unknown>,
): QuickPickItem<string>[] {
  const sections = schema.sections ?? [];
  const all = Object.entries(schema.properties).filter(([key]) => key !== '$schema');
  return sections.flatMap(({ id, title }) =>
    all
      .filter(([, p]) => p.section === id)
      .map(([key, p]) => {
        const value = show(values[key]);
        const modified = !same(values[key], p.default);
        const detail = (p.description ?? '').replaceAll('`', '');
        return {
          label: key,
          description: value,
          tag: modified ? 'modified' : undefined,
          detail,
          section: title,
          ariaLabel: `${key}: ${value}${modified ? ', modified' : ''}. ${detail}`,
          value: key,
        };
      }),
  );
}

/** Keys matching `query`, best first, then settings with its words in their texts or values. */
export function filterSettings(
  schema: SettingsSchema,
  items: readonly QuickPickItem<string>[],
  query: string,
): Ranked<QuickPickItem<string>>[] {
  const byKey = rank(items, query, (i) => i.label);
  if (!query.trim()) return byKey;
  const words = query.toLowerCase().trim().split(/\s+/);
  const rest = items.filter((i) => {
    if (fuzzyMatch(query, i.label)) return false;
    const p = schema.properties[i.value];
    const text = [
      i.label,
      i.description,
      i.detail,
      ...(p?.enum ?? []),
      ...(p?.enumDescriptions ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return [...byKey, ...rest.map((item) => ({ item, match: { score: 0, positions: [] } }))];
}

/** What was typed for `key`: its value, or why it can't be. */
export function parseInput(
  schema: SettingsSchema,
  key: string,
  text: string,
): { value: unknown } | { error: string } {
  const p = schema.properties[key];
  const json = p?.type === 'string' ? JSON.stringify(text) : text;
  const error = `${key}: expected ${p?.['x-expected'] ?? 'another value'}`;
  try {
    const value: unknown = JSON.parse(json);
    return validate(`{${JSON.stringify(key)}: ${json}}`, schema).length ? { error } : { value };
  } catch {
    return { error };
  }
}

/** `Esc` in a sub-pick. */
const BACK = Symbol('back');

export async function changeSetting(o: ChangeSettingOptions): Promise<void> {
  // Focus given back when the whole flow is cancelled, not between two picks.
  const restoreFocus = (answer: unknown): void => {
    if (answer === undefined) o.restoreFocus();
  };
  if (o.unsaved) {
    const answer = await quickPick(
      [
        { label: 'Save settings.json and continue', value: 'save' },
        { label: 'Show settings.json', value: 'show' },
      ],
      {
        placeholder: 'settings.json has unsaved changes',
        restoreFocus: () => o.restoreFocus(),
      },
    );
    if (answer === 'show') o.unsaved.show();
    if (answer !== 'save' || !(await o.unsaved.save())) return;
  }
  const schema = await o.schema();

  // Values written but not applied yet: the file is watched, applying follows.
  const written = new Map<string, unknown>();
  let pending = 0;
  let writes: Promise<unknown> = Promise.resolve();
  let update: OpenPick<string>['update'] | undefined;
  const values = () => ({ ...o.values(), ...Object.fromEntries(written) });
  const redraw = (): void => update?.(settingItems(schema, values()));
  const write = (key: string, value: unknown): void => {
    if (same(values()[key], value)) return;
    written.set(key, value);
    pending++;
    // One after the other: each reads the file the one before wrote.
    writes = writes.then(async () => {
      try {
        await o.write(key, value);
        pending--;
      } catch (e) {
        pending--;
        written.delete(key);
        redraw();
        o.onError(e);
      }
    });
  };
  o.onOpen(() => {
    if (!pending) written.clear();
    redraw();
  });

  let query = '';
  let active: string | undefined;
  for (;;) {
    const key = await quickPick(settingItems(schema, values()), {
      placeholder: 'Change a setting',
      title: 'Change Setting',
      className: 'setting-pick',
      query,
      active,
      filter: (items, q) => filterSettings(schema, items, q),
      onOpen: (u) => (update = u),
      onEnter: (k, pick) => {
        query = pick.query;
        if (schema.properties[k]?.type !== 'boolean') return false;
        write(k, !values()[k]);
        redraw();
        return true;
      },
      restoreFocus,
    });
    update = undefined;
    const p = key === undefined ? undefined : schema.properties[key];
    if (key === undefined || !p) return;
    const current = values()[key];
    const answer = await (p.enum
      ? quickPick(enumItems(p, current), {
          placeholder: key,
          active: current,
          escape: BACK,
          restoreFocus,
        })
      : quickPick(inputItems(schema, key), {
          placeholder: p['x-expected'] ?? key,
          title: key,
          query: p.type === 'string' ? String(current) : show(current),
          escape: BACK,
          restoreFocus,
        }));
    if (answer === undefined) return;
    if (answer !== BACK) write(key, answer);
    active = key;
  }
}

function enumItems(p: SchemaProperty, current: unknown): QuickPickItem<unknown>[] {
  return (p.enum ?? []).map((v, i) => ({
    label: v,
    description: p.enumDescriptions?.[i],
    tag: [v === current && 'current', v === p.default && 'default'].filter(Boolean).join(' · '),
    value: v,
  }));
}

/** One row under the field: what `Enter` sets, or why it can't. */
const inputItems =
  (schema: SettingsSchema, key: string) =>
  (text: string): QuickPickItem<unknown>[] => {
    const r = parseInput(schema, key, text);
    return 'error' in r
      ? [{ label: r.error, disabled: true, value: undefined }]
      : [
          {
            label: `Set ${key} to ${show(r.value)}`,
            tag: same(r.value, schema.properties[key]?.default) ? 'default' : undefined,
            value: r.value,
          },
        ];
  };
