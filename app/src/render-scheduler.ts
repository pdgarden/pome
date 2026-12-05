/**
 * When to render the preview (EDITOR_SPEC §8): `debounceMs` after the last
 * change, and at least every `maxWaitMs` during a continuous burst of edits.
 * Every request gets a new generation; a result is applied only if it is
 * newer than the last one applied, so a slow old render never overwrites a
 * newer one.
 */

export interface SchedulerOptions<R> {
  debounceMs: number;
  maxWaitMs: number;
  /** Current editor text; read only when a render starts. */
  text: () => string;
  /** Renders `text`. `null` = superseded by a newer request (nothing to apply). */
  render: (text: string, generation: number) => Promise<R | null>;
  apply: (result: R, generation: number) => void;
  /** The render failed: keep the last good preview, show the error. */
  fail: (error: unknown, generation: number) => void;
}

export class RenderScheduler<R> {
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private maxWait: ReturnType<typeof setTimeout> | undefined;
  private sent = 0;
  private settled = 0;

  constructor(private readonly o: SchedulerOptions<R>) {}

  /** The document changed. */
  changed(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.flush(), this.o.debounceMs);
    this.maxWait ??= setTimeout(() => this.flush(), this.o.maxWaitMs);
  }

  /** Renders now (first render, or a pending change). */
  flush(): void {
    clearTimeout(this.debounce);
    clearTimeout(this.maxWait);
    this.debounce = this.maxWait = undefined;
    const generation = ++this.sent;
    this.o.render(this.o.text(), generation).then(
      (result) => {
        if (result === null || generation <= this.settled) return;
        this.settled = generation;
        this.o.apply(result, generation);
      },
      (error: unknown) => {
        if (generation <= this.settled) return;
        this.settled = generation;
        this.o.fail(error, generation);
      },
    );
  }

  /** Stops: pending timers are dropped, and results still in flight are ignored. */
  dispose(): void {
    clearTimeout(this.debounce);
    clearTimeout(this.maxWait);
    this.settled = Infinity;
  }
}
