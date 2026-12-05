/**
 * Zen mode (EDITOR_SPEC §4.1): `Esc Esc` exits, two presses of `Esc` within
 * 500 ms. The first press keeps its usual action (collapse cursors, close a
 * panel); only the second one counts for Zen.
 */
export class DoubleEscape {
  private last = -Infinity;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly ms = 500,
  ) {}

  /** An `Esc` press: `true` when it is the second of a pair. */
  press(): boolean {
    const t = this.now();
    const double = t - this.last <= this.ms;
    this.last = double ? -Infinity : t;
    return double;
  }

  /** Any other key breaks the pair. */
  reset(): void {
    this.last = -Infinity;
  }
}
