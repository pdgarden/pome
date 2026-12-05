/**
 * Languages of fenced code in the editor (EDITOR_SPEC §5.4, §13.1): a hand
 * list of descriptions, each grammar its own chunk loaded the first time a
 * fence names it (`markdown({ codeLanguages })` reparses once it is in).
 * The list follows the common highlight.js names and aliases of the preview
 * (`preview/hljs-languages.ts`), not all 193: a fence in another language
 * stays plain in the editor and is still colored in the preview.
 */
import { LanguageDescription, type LanguageSupport } from '@codemirror/language';

type Load = () => Promise<LanguageSupport>;

/** A legacy (CodeMirror 5) mode, through `StreamLanguage` (`legacy-lang.ts`). */
const legacy =
  (mode: string): Load =>
  () =>
    import('./legacy-lang').then((m) => m.legacyLanguage(mode));

const d = (name: string, alias: string[], load: Load): LanguageDescription =>
  LanguageDescription.of({ name, alias, load });

export const FENCE_LANGUAGES: readonly LanguageDescription[] = [
  d('JavaScript', ['js', 'javascript', 'jsx', 'mjs', 'cjs', 'node'], () =>
    import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true })),
  ),
  d('TypeScript', ['ts', 'typescript', 'tsx', 'mts', 'cts'], () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ typescript: true, jsx: true }),
    ),
  ),
  d('JSON', ['json', 'jsonc', 'json5', 'geojson'], () =>
    import('@codemirror/lang-json').then((m) => m.json()),
  ),
  d('HTML', ['html', 'htm', 'xhtml', 'vue', 'svelte'], () =>
    import('@codemirror/lang-html').then((m) => m.html()),
  ),
  d('CSS', ['css', 'scss', 'less'], () => import('@codemirror/lang-css').then((m) => m.css())),
  d('XML', ['xml', 'svg', 'plist', 'xsd', 'xsl', 'rss', 'atom'], () =>
    import('@codemirror/lang-xml').then((m) => m.xml()),
  ),
  d('Python', ['python', 'py', 'py3', 'gyp', 'ipython'], () =>
    import('@codemirror/lang-python').then((m) => m.python()),
  ),
  d('Rust', ['rust', 'rs'], () => import('@codemirror/lang-rust').then((m) => m.rust())),
  d('C++', ['c', 'h', 'cpp', 'c++', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'ino'], () =>
    import('@codemirror/lang-cpp').then((m) => m.cpp()),
  ),
  d('Java', ['java', 'jsp'], () => import('@codemirror/lang-java').then((m) => m.java())),
  d('Go', ['go', 'golang'], () => import('@codemirror/lang-go').then((m) => m.go())),
  d('PHP', ['php', 'php3', 'php4', 'php5', 'php7', 'php8'], () =>
    import('@codemirror/lang-php').then((m) => m.php()),
  ),
  d('SQL', ['sql', 'mysql', 'postgres', 'postgresql', 'pgsql', 'sqlite', 'plsql'], () =>
    import('@codemirror/lang-sql').then((m) => m.sql()),
  ),
  d('YAML', ['yaml', 'yml'], () => import('@codemirror/lang-yaml').then((m) => m.yaml())),
  d('Markdown', ['markdown', 'md', 'mkdown', 'mkd'], () =>
    import('@codemirror/lang-markdown').then((m) => m.markdown({ base: m.markdownLanguage })),
  ),
  d('Shell', ['bash', 'sh', 'shell', 'zsh', 'ksh', 'console', 'shellsession'], legacy('shell')),
  d('TOML', ['toml'], legacy('toml')),
  d('INI', ['ini', 'cfg', 'conf', 'properties', 'editorconfig', 'gitconfig'], legacy('properties')),
  d('Diff', ['diff', 'patch'], legacy('diff')),
  d('Dockerfile', ['dockerfile', 'docker'], legacy('dockerfile')),
  d('Ruby', ['ruby', 'rb', 'gemspec', 'podspec', 'thor', 'irb'], legacy('ruby')),
  d('Swift', ['swift'], legacy('swift')),
  d('Kotlin', ['kotlin', 'kt', 'kts'], legacy('kotlin')),
  d('Scala', ['scala'], legacy('scala')),
  d('C#', ['csharp', 'cs', 'c#'], legacy('csharp')),
  d('Objective-C', ['objectivec', 'objective-c', 'objc', 'mm', 'obj-c'], legacy('objectiveC')),
  d('Dart', ['dart'], legacy('dart')),
  d('Lua', ['lua'], legacy('lua')),
  d('Perl', ['perl', 'pl', 'pm'], legacy('perl')),
  d('PowerShell', ['powershell', 'ps', 'ps1', 'pwsh'], legacy('powershell')),
  d('R', ['r'], legacy('r')),
  d('Haskell', ['haskell', 'hs'], legacy('haskell')),
  d('Elm', ['elm'], legacy('elm')),
  d('Erlang', ['erlang', 'erl'], legacy('erlang')),
  d('Clojure', ['clojure', 'clj', 'edn'], legacy('clojure')),
  d('OCaml', ['ocaml', 'ml'], legacy('oCaml')),
  d('F#', ['fsharp', 'fs', 'f#'], legacy('fSharp')),
  d('Julia', ['julia', 'jl'], legacy('julia')),
  d('Groovy', ['groovy', 'gradle'], legacy('groovy')),
  d('Protobuf', ['protobuf', 'proto'], legacy('protobuf')),
  d('CMake', ['cmake', 'cmake.in'], legacy('cmake')),
  d('Nginx', ['nginx', 'nginxconf'], legacy('nginx')),
  d('LaTeX', ['latex', 'tex'], legacy('stex')),
  d('Mermaid', ['mermaid', 'mmd'], legacy('mermaid')),
];

/** A fence's language, as `markdown()` matches it (name or alias, any case). */
export function fenceLanguage(info: string): LanguageDescription | null {
  const name = /\S*/.exec(info)?.[0] ?? '';
  return name ? LanguageDescription.matchLanguageName(FENCE_LANGUAGES, name, true) : null;
}
