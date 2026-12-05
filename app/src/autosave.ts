import { Debouncer } from './debounce';

/** Auto save setting (EDITOR_SPEC §4.2), wired to `settings.json` in step 08. */
export type AutoSaveMode = 'off' | 'onFocusChange' | 'afterDelay';

export interface AutoSaveOptions {
  mode: AutoSaveMode;
  /** `afterDelay`: 1 s. */
  delayMs?: number;
  /** Dirty, has a path, writable. */
  canSave: () => boolean;
  save: () => void;
}

export class AutoSave {
  mode: AutoSaveMode;
  private readonly delay: Debouncer;

  constructor(private readonly o: AutoSaveOptions) {
    this.mode = o.mode;
    this.delay = new Debouncer(() => this.saveIfNeeded(), o.delayMs ?? 1000);
  }

  setMode(mode: AutoSaveMode): void {
    this.mode = mode;
    if (mode !== 'afterDelay') this.delay.cancel();
  }

  /** The document changed. */
  changed(): void {
    if (this.mode === 'afterDelay') this.delay.trigger();
  }

  /** The window lost focus. */
  focusLost(): void {
    if (this.mode === 'onFocusChange') this.saveIfNeeded();
  }

  private saveIfNeeded(): void {
    if (this.mode !== 'off' && this.o.canSave()) this.o.save();
  }
}
