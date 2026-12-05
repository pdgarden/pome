/**
 * highlight.js behind the preview's `Engine` (step 12). A lazy chunk of its
 * own, loaded with the first code block: the core and the language tables
 * (193 loaders + aliases) stay out of the preview's entry.
 */
import hljs from 'highlight.js/lib/core';
import type { Engine } from './highlight';
import { ALIASES, COMMON, DEPS, LOADERS } from './hljs-languages';

/** Larger blocks without a language aren't auto-detected (it runs every common language). */
export const AUTO_MAX_CHARS = 20_000;

/** The language a fence name refers to, `null` when highlight.js has none. */
export function resolveLanguage(fence: string | undefined): string | null {
  const name = fence?.trim().toLowerCase();
  if (!name) return null;
  if (Object.hasOwn(LOADERS, name)) return name;
  return Object.hasOwn(ALIASES, name) ? (ALIASES[name] ?? null) : null;
}

hljs.configure({ ignoreUnescapedHTML: true });
const registering = new Map<string, Promise<void>>();

/** Registers one language (its chunk loaded once). */
function register(name: string): Promise<void> {
  let p = registering.get(name);
  if (!p) {
    const loader = LOADERS[name];
    p = loader
      ? loader().then((m) => hljs.registerLanguage(name, m.default))
      : Promise.reject(new Error(`no highlight.js language ${name}`));
    registering.set(name, p);
  }
  return p;
}

/**
 * Registers a language and, transitively, the ones it embeds (`subLanguage`;
 * HTML ↔ JavaScript embed each other, hence the `seen` set).
 */
async function load(name: string, seen = new Set<string>()): Promise<void> {
  if (seen.has(name)) return;
  seen.add(name);
  await register(name);
  await Promise.all((DEPS[name] ?? []).map((d) => load(d, seen)));
}

export const engine: Engine = {
  async prepare(fence) {
    if (!fence) {
      await Promise.all(COMMON.map((n) => load(n)));
      return true;
    }
    const language = resolveLanguage(fence);
    if (!language) return false;
    await load(language);
    return true;
  },
  highlight(code, fence) {
    if (!fence) return code.length > AUTO_MAX_CHARS ? null : hljs.highlightAuto(code, COMMON).value;
    const language = resolveLanguage(fence);
    if (!language || !hljs.getLanguage(language)) return null;
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  },
};
