/**
 * A small LRU cache (a `Map` keeps insertion order), bounded by entry count
 * and, optionally, by total string length.
 *
 * The preview's caches (highlighted code, Temml output, Mermaid SVGs) are
 * created by the app window and reached by the preview iframe through the
 * bridge (EDITOR_SPEC §13.1): a reloaded or recreated iframe finds them warm.
 * They hold strings only, so nothing in them belongs to (and keeps alive) the
 * iframe's realm.
 */
export class Lru<V> {
  private readonly map = new Map<string, V>();
  private chars = 0;
  hits = 0;

  /** `maxChars` bounds the summed length of keys + string values (UTF-16 units). */
  constructor(
    private readonly size: number,
    private readonly maxChars = Infinity,
  ) {}

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v === undefined) return undefined;
    this.hits++;
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  set(key: string, v: V): void {
    this.delete(key);
    this.map.set(key, v);
    this.chars += weight(key, v);
    while (this.map.size > this.size || (this.chars > this.maxChars && this.map.size > 1)) {
      const oldest = this.map.keys().next().value as string;
      this.delete(oldest);
    }
  }

  get length(): number {
    return this.map.size;
  }

  /** Summed length of keys + string values. */
  get weight(): number {
    return this.chars;
  }

  private delete(key: string): void {
    const old = this.map.get(key);
    if (old === undefined) return;
    this.chars -= weight(key, old);
    this.map.delete(key);
  }
}

function weight(key: string, v: unknown): number {
  return key.length + (typeof v === 'string' ? v.length : 0);
}

/** The preview caches of one window (EDITOR_SPEC §13.1: by content + theme). */
export interface PreviewCaches {
  /** Highlighted code HTML, by fence name + source. */
  highlight: Lru<string>;
  /** Temml output (encoded result), by mode + TeX. */
  math: Lru<string>;
  /** Mermaid SVG (encoded result), by theme + source. */
  mermaid: Lru<string>;
}

export function createPreviewCaches(): PreviewCaches {
  return {
    highlight: new Lru(500, 8_000_000),
    math: new Lru(1000, 4_000_000),
    mermaid: new Lru(100, 8_000_000),
  };
}
