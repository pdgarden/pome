/**
 * "Preferences: Show Modified Settings" and "Preferences: Reset Setting to
 * Default…" (EDITOR_SPEC §11): the settings that differ from their default
 * (`settings::modified`, Rust). `Enter` shows one in `settings.json`, or
 * resets it; `Mod+Backspace` resets it in both. Loaded on first use.
 */
import {
  filterSettings,
  resetKeys,
  settingsSaved,
  show,
  type ModifiedSetting,
  type SettingsPickOptions,
} from './change-setting';
import { quickPick, type OpenPick, type QuickPickItem } from './quick-pick';
import type { SettingsSchema } from './settings-editor';

export interface ModifiedSettingsOptions extends SettingsPickOptions {
  /** What `Enter` does; the pick stays open after a reset. */
  enter: 'show' | 'reset';
  /** The list can't be made: `settings.json` is broken or can't be read. */
  onUnreadable: (e: unknown) => void;
  /** Opens `settings.json` on a setting, its value selected. */
  open: (m: ModifiedSetting, schema: SettingsSchema) => unknown;
}

/** The rows: key, value in the file, default; by section, in the schema's order. */
export function modifiedItems(
  schema: SettingsSchema,
  list: readonly ModifiedSetting[],
  reset: string,
): QuickPickItem<string>[] {
  if (!list.length) return [{ label: 'No settings changed', disabled: true, value: '' }];
  return (schema.sections ?? []).flatMap(({ id, title }) =>
    list
      .filter((m) => schema.properties[m.key]?.section === id)
      .map((m) => {
        const value = show(m.value);
        const expected = schema.properties[m.key]?.['x-expected'] ?? 'another value';
        const detail = m.invalid
          ? `Not used: expected ${expected}. Default: ${show(m.default)}`
          : `Default: ${show(m.default)}`;
        return {
          label: m.key,
          description: value,
          tag: m.invalid ? 'invalid' : undefined,
          action: reset,
          detail,
          section: title,
          ariaLabel: `${m.key}: ${value}. ${detail}`,
          value: m.key,
        };
      }),
  );
}

export async function modifiedSettings(o: ModifiedSettingsOptions): Promise<void> {
  if (!(await settingsSaved(o))) return;
  const schema = await o.schema();
  let list: ModifiedSetting[];
  try {
    list = await o.modified();
  } catch (e) {
    o.onUnreadable(e);
    return;
  }
  const items = () => modifiedItems(schema, list, resetKeys(o.mac));
  let update: OpenPick<string>['update'] | undefined;
  const refresh = async (): Promise<void> => {
    list = await o.modified();
    update?.(items());
  };
  // One after the other: each reads the file the one before wrote.
  let resets: Promise<unknown> = Promise.resolve();
  const reset = (key: string): void => {
    resets = resets.then(() => o.reset(key).then(refresh)).catch(o.onError);
  };
  // The file may be broken while another program writes it: the rows stay.
  o.onOpen(() => void refresh().catch(() => undefined));
  const key = await quickPick(items(), {
    placeholder: o.enter === 'show' ? 'Modified settings' : 'Reset a setting to its default',
    className: 'setting-pick',
    // "No settings changed" shows whatever is typed.
    filter: (rows, q) => filterSettings(schema, rows, list.length ? q : ''),
    onOpen: (u) => (update = u),
    onEnter: (k) => {
      if (o.enter === 'show') return false;
      reset(k);
      return true;
    },
    onAction: reset,
    mac: o.mac,
    restoreFocus: o.restoreFocus,
  });
  update = undefined;
  const m = list.find((x) => x.key === key);
  if (m) await o.open(m, schema);
}
