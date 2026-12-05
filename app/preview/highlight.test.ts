// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Highlighter, Lru, type Engine, type HighlightStats } from './highlight';
import { engine as hljsEngine, resolveLanguage } from './hljs-engine';

/** An engine that wraps the code in a span named after the fence. */
interface FakeEngine extends Engine {
  calls: string[];
  prepares: string[];
  failing: Set<string>;
}

function fakeEngine(known = ['rust', 'rs', 'python', 'js']): FakeEngine {
  const e: FakeEngine = {
    calls: [] as string[],
    prepares: [] as string[],
    failing: new Set<string>(),
    prepare(fence: string): Promise<boolean> {
      e.prepares.push(fence);
      if (e.failing.has(fence)) return Promise.reject(new Error(fence));
      return Promise.resolve(fence === '' || known.includes(fence));
    },
    highlight(code: string, fence: string): string {
      e.calls.push(fence || 'auto');
      return `<span class="hl-${fence || 'auto'}">${code.replace(/</g, '&lt;')}</span>`;
    },
  };
  return e;
}

function setup() {
  const engine = fakeEngine();
  const tasks: (() => void)[] = [];
  const reports: HighlightStats[] = [];
  const h = new Highlighter({
    engine,
    later: (f) => tasks.push(f),
    done: (s) => reports.push({ ...s }),
  });
  /** Runs the scheduled slices and the language loads until idle. */
  const drain = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 0));
      const t = tasks.splice(0);
      t.forEach((f) => f());
      if (!t.length && !h.pending) break;
    }
  };
  return { engine, h, drain, reports, tasks };
}

const code = (text: string, lang?: string): HTMLElement => {
  const c = document.createElement('code');
  if (lang) c.dataset.lang = lang;
  c.textContent = text;
  document.body.append(c);
  return c;
};

describe('resolveLanguage', () => {
  it('maps names and aliases, case-insensitive', () => {
    expect(resolveLanguage('javascript')).toBe('javascript');
    expect(resolveLanguage('js')).toBe('javascript');
    expect(resolveLanguage('JS')).toBe('javascript');
    expect(resolveLanguage('sh')).toBe('bash');
    expect(resolveLanguage('html')).toBe('xml');
    expect(resolveLanguage('py')).toBe('python');
    expect(resolveLanguage('yml')).toBe('yaml');
  });

  it('returns null for unknown or empty names, and for Object keys', () => {
    expect(resolveLanguage('nope-lang')).toBeNull();
    expect(resolveLanguage('')).toBeNull();
    expect(resolveLanguage(undefined)).toBeNull();
    expect(resolveLanguage('constructor')).toBeNull();
    expect(resolveLanguage('__proto__')).toBeNull();
  });
});

describe('Lru', () => {
  it('evicts the least recently used entry', () => {
    const l = new Lru<number>(2);
    l.set('a', 1);
    l.set('b', 2);
    l.get('a');
    l.set('c', 3);
    expect(l.get('b')).toBeUndefined();
    expect(l.get('a')).toBe(1);
    expect(l.length).toBe(2);
  });
});

describe('Highlighter', () => {
  it('loads the language, then highlights off the call (not synchronously)', async () => {
    const { engine, h, drain, reports } = setup();
    const c = code('let x = 1;', 'JS');
    h.add(c);
    h.settle();
    expect(c.classList.contains('hljs')).toBe(false);
    await drain();
    expect(engine.prepares).toEqual(['js']);
    expect(c.innerHTML).toBe('<span class="hl-js">let x = 1;</span>');
    expect(c.classList.contains('hljs')).toBe(true);
    expect(reports).toEqual([expect.objectContaining({ blocks: 1, cached: 0 })]);
  });

  it('leaves an unknown language as plain text, without loading anything', async () => {
    const { engine, h, drain } = setup();
    const c = code('a <b>', 'klingon');
    h.add(c);
    await drain();
    expect(engine.calls).toEqual([]);
    expect(c.textContent).toBe('a <b>');
    expect(c.classList.contains('hljs')).toBe(false);
    // Known unknown: not even queued the next time.
    h.add(code('x', 'klingon'));
    expect(h.pending).toBe(0);
  });

  it('auto-detects blocks without a language among the common set', async () => {
    const { engine, h, drain } = setup();
    const c = code('SELECT 1');
    h.add(c);
    await drain();
    expect(engine.prepares).toEqual(['']);
    expect(engine.calls).toEqual(['auto']);
    expect(c.classList.contains('hljs')).toBe(true);
  });

  it('a block that comes back is highlighted at once from the cache', async () => {
    const { engine, h, drain, reports } = setup();
    h.add(code('fn main() {}', 'rust'));
    await drain();
    const again = code('fn main() {}', 'rust');
    h.add(again);
    h.settle();
    expect(again.classList.contains('hljs')).toBe(true);
    expect(engine.calls).toEqual(['rust']);
    expect(h.cache.hits).toBe(1);
    expect(reports.at(-1)).toEqual(expect.objectContaining({ blocks: 0, cached: 1 }));
  });

  it('the cache is keyed by language and text', async () => {
    const { engine, h, drain } = setup();
    h.add(code('x', 'rust'));
    h.add(code('x', 'python'));
    h.add(code('y', 'rust'));
    await drain();
    expect(engine.calls.sort()).toEqual(['python', 'rust', 'rust']);
    expect(engine.prepares.sort()).toEqual(['python', 'rust']);
  });

  it('skips blocks removed before their turn, and already highlighted ones', async () => {
    const { engine, h, drain } = setup();
    const gone = code('a', 'rust');
    h.add(gone);
    gone.remove();
    const done = code('b', 'rust');
    done.classList.add('hljs');
    h.add(done);
    await drain();
    expect(engine.calls).toEqual([]);
  });

  it('a language that fails to load leaves its blocks plain', async () => {
    const { engine, h, drain } = setup();
    engine.failing.add('rs');
    const c = code('x', 'rs');
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => errors.push(a);
    try {
      h.add(c);
      await drain();
    } finally {
      console.error = orig;
    }
    expect(c.classList.contains('hljs')).toBe(false);
    expect(errors).toHaveLength(1);
  });

  it('works in slices: yields once the slice budget is spent', async () => {
    const engine = fakeEngine();
    let t = 0;
    const tasks: (() => void)[] = [];
    const h = new Highlighter({ engine, later: (f) => tasks.push(f), now: () => (t += 4) });
    for (let i = 0; i < 4; i++) h.add(code(`line ${i}`, 'rust'));
    tasks.splice(0).forEach((f) => f()); // first job: prepares rust
    await new Promise((r) => setTimeout(r, 0));
    tasks.splice(0).forEach((f) => f());
    // 4 ms per clock read, 6 ms budget: one block per slice.
    expect(engine.calls.length).toBe(1);
    expect(h.pending).toBe(3);
  });
});

describe('hljs engine (highlight.js itself)', () => {
  it('loads a language by alias with what it embeds, and escapes the code', async () => {
    expect(await hljsEngine.prepare('html')).toBe(true);
    const out = hljsEngine.highlight(
      '<p onclick="x()">a &amp; <script>let a = 1</script></p>',
      'html',
    );
    expect(out).toContain('hljs-tag');
    expect(out).not.toContain('<p ');
    expect(out).not.toContain('<script>');
    expect(out).toContain('hljs-keyword'); // the embedded JavaScript is highlighted
  });

  it('unknown fences are plain; no fence auto-detects', async () => {
    expect(await hljsEngine.prepare('nope')).toBe(false);
    expect(hljsEngine.highlight('x', 'nope')).toBeNull();
    expect(await hljsEngine.prepare('')).toBe(true);
    expect(hljsEngine.highlight('def f(x):\n    return x\n', '')).toContain('hljs-');
  });
});
