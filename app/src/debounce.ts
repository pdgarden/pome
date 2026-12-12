/**
 * Runs `run` `delayMs` after the last `trigger()`, and at least every
 * `maxWaitMs` while triggers keep coming (crash backups ≤ 2 s after the last
 * change, auto save after a delay: EDITOR_SPEC §4.2).
 */
export class Debouncer {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private maxTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly run: () => void,
    /** Applies from the next `trigger()`. */
    public delayMs: number,
    private readonly maxWaitMs?: number,
  ) {}

  get pending(): boolean {
    return this.timer !== undefined;
  }

  trigger(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delayMs);
    if (this.maxWaitMs !== undefined && this.maxTimer === undefined)
      this.maxTimer = setTimeout(() => this.flush(), this.maxWaitMs);
  }

  /** Runs now if something is pending. */
  flush(): void {
    if (this.timer === undefined) return;
    this.cancel();
    this.run();
  }

  cancel(): void {
    clearTimeout(this.timer);
    clearTimeout(this.maxTimer);
    this.timer = undefined;
    this.maxTimer = undefined;
  }
}
