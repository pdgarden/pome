/**
 * Back / forward across tabs (EDITOR_SPEC §5.6, step 22). Each document keeps
 * its own stops (`nav-history.ts`); when it has none left in that direction,
 * the window's history takes over: a jump to another file (a `.md` link,
 * follow link) records where it left from. A stop names its tab and file, so
 * going back to a closed file reopens it.
 */

export interface NavSpot {
  /** Tab id when recorded (it may be closed since). */
  tab: string;
  /** Its file: reopened if the tab is gone; `null` = untitled (dropped on close). */
  path: string | null;
  /** Cursor offset. */
  pos: number;
}

export const MAX_SPOTS = 50;

export class CrossNav {
  private back: NavSpot[] = [];
  private fwd: NavSpot[] = [];

  /** Leaving `from` for another tab by a jump: a new stop, the forward list dropped. */
  record(from: NavSpot): void {
    this.back = [...this.back, from].slice(-MAX_SPOTS);
    this.fwd = [];
  }

  /** The spot to go back to (no local stop left); `here` becomes a forward stop. */
  goBack(here: NavSpot): NavSpot | undefined {
    return this.travel(this.back, this.fwd, here);
  }

  goForward(here: NavSpot): NavSpot | undefined {
    return this.travel(this.fwd, this.back, here);
  }

  private travel(from: NavSpot[], to: NavSpot[], here: NavSpot): NavSpot | undefined {
    let s = from.pop();
    // Stops in the tab we're in add nothing (its own history handles it).
    while (s && s.tab === here.tab) s = from.pop();
    if (s) to.push(here);
    return s;
  }

  /** A tab closed: its untitled stops go, a file's stay (reopened on demand). */
  closed(tab: string, path: string | null): void {
    if (path !== null) return;
    this.back = this.back.filter((s) => s.tab !== tab);
    this.fwd = this.fwd.filter((s) => s.tab !== tab);
  }

  get sizes(): [number, number] {
    return [this.back.length, this.fwd.length];
  }
}
