// Release-build checks (step 29, EDITOR_SPEC §7 / §13.1): run in CI on the
// Vite build, because `tauri dev` applies `devCsp` and serves from Vite, so a
// broken release CSP or a remote URL in the bundle is never seen locally.
//
// - `tauri.conf.json` has a release CSP (`app.security.csp`) that keeps
//   scripts, styles, fonts and connections on the app's own origin;
// - `dist/` loads nothing from the network: no remote URL in the HTML or CSS,
//   and in scripts only the URL strings of `ALLOWED_SCRIPT_URLS` (XML
//   namespaces, links in libraries' error messages: never fetched), and the
//   XML namespaces of inline SVGs in CSS.
//
// Usage: `npm run build && node scripts/check-release.mjs [dist] [tauri.conf.json]`
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** XML namespaces: identifiers, never loaded (also in CSS `data:` SVGs). */
const NAMESPACES = ['http://www.w3.org/'];

/** URL prefixes allowed in scripts: inert strings, never loaded. */
export const ALLOWED_SCRIPT_URLS = [
  ...NAMESPACES, // SVG / MathML / XLink
  'http://www.eclipse.org/elk/', // ELK graph namespace (Mermaid layout)
  'http://www.eclipse.org/emf/', // EMF namespace (ELK)
  'https://chevrotain.io/docs/', // parser error messages (Mermaid)
  'https://github.com/chevrotain/chevrotain/issues',
  'https://github.com/mermaid-js/mermaid/issues',
  'https://github.com/mermaid-js/mermaid/releases/',
  'https://github.com/markedjs/marked',
  'https://github.com/highlightjs/highlight.js/', // console warnings
  'https://langium.org/docs/',
  'https://en.wikipedia.org/wiki/',
  'https://rolldown.rs/',
];

const URL_RE = /(?:\bhttps?:|(?<![\w:/]))\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}[^\s"'`)<>\\]*/gi;

/** Directives whose sources must stay on the app (no remote host, no inline script). */
const LOCAL_ONLY = ['default-src', 'script-src', 'style-src', 'font-src', 'connect-src'];

/**
 * Problems with a Tauri config's release CSP.
 * @param {unknown} conf parsed `tauri.conf.json`
 * @returns {string[]}
 */
export function checkCsp(conf) {
  const csp = /** @type {any} */ (conf)?.app?.security?.csp;
  if (csp == null || csp === '')
    return ['app.security.csp is not set (release builds would run without a CSP)'];
  /** @type {Record<string, string>} */
  let directives;
  if (typeof csp === 'string') {
    directives = {};
    for (const part of csp.split(';')) {
      const [name, ...sources] = part.trim().split(/\s+/);
      if (name) directives[name] = sources.join(' ');
    }
  } else {
    directives = Object.fromEntries(
      Object.entries(csp).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)]),
    );
  }
  const problems = [];
  for (const name of ['default-src', 'script-src', 'object-src']) {
    if (!(name in directives)) problems.push(`CSP has no ${name}`);
  }
  for (const name of LOCAL_ONLY) {
    const sources = directives[name];
    if (sources === undefined) continue;
    for (const source of sources.split(/\s+/)) {
      if (source === '*' || source === 'https:' || source === 'http:') {
        problems.push(`CSP ${name} allows any remote host (${source})`);
      } else if (
        /^(https?|wss?):\/\//.test(source) &&
        !/^(https?|wss?):\/\/[a-z0-9.-]*localhost(:\d+)?$/.test(source)
      ) {
        problems.push(`CSP ${name} allows a remote host (${source})`);
      }
    }
  }
  const script = directives['script-src'] ?? directives['default-src'] ?? '';
  for (const bad of ["'unsafe-eval'", "'unsafe-inline'", 'data:', 'blob:']) {
    if (script.split(/\s+/).includes(bad)) problems.push(`CSP script-src allows ${bad}`);
  }
  if (directives['object-src'] !== undefined && directives['object-src'] !== "'none'") {
    problems.push(`CSP object-src is not 'none'`);
  }
  return problems;
}

/**
 * Remote URLs in one built file that are not allowed.
 * @param {string} name file name (its extension picks the rules)
 * @param {string} text file content
 * @returns {string[]}
 */
export function remoteUrls(name, text) {
  const isScript = ['.js', '.mjs'].includes(extname(name));
  const found = [];
  for (const match of text.matchAll(URL_RE)) {
    const url = match[0];
    // `//` inside a script is usually a comment or a regex, not a URL: only
    // explicit http(s) URLs count there; HTML / CSS also catch `//host` ones.
    if (isScript && !/^https?:/i.test(url)) continue;
    const allowed = isScript ? ALLOWED_SCRIPT_URLS : NAMESPACES;
    if (allowed.some((prefix) => url.startsWith(prefix))) continue;
    found.push(url);
  }
  return found;
}

/**
 * Problems in a built `dist/` directory.
 * @param {string} dir
 * @returns {string[]}
 */
export function checkDist(dir) {
  const problems = [];
  let files = 0;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (!['.html', '.js', '.mjs', '.css'].includes(extname(entry.name))) continue;
    files += 1;
    for (const url of remoteUrls(entry.name, readFileSync(path, 'utf8'))) {
      problems.push(`${relative(dir, path)}: remote URL ${url}`);
    }
  }
  if (files === 0) problems.push(`${dir}: no HTML / JS / CSS files (run \`npm run build\` first)`);
  return problems;
}

function main() {
  const root = resolve(import.meta.dirname, '..');
  const dist = resolve(process.argv[2] ?? join(root, 'dist'));
  const confPath = resolve(process.argv[3] ?? join(root, 'src-tauri/tauri.conf.json'));
  const problems = [...checkCsp(JSON.parse(readFileSync(confPath, 'utf8'))), ...checkDist(dist)];
  if (problems.length > 0) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(
      `\n${problems.length} release check(s) failed. Allowed inert URLs: scripts/check-release.mjs`,
    );
    process.exit(1);
  }
  console.log('✓ release CSP set, no remote URLs in dist/');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
