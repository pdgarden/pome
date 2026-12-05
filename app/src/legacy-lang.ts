/**
 * Legacy (CodeMirror 5) modes for fenced code and TOML front matter
 * (`fence-languages.ts`), lazy: this module and each mode are their own
 * chunks. Mermaid has no published mode: a small one here.
 */
import { LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';

type Mode = StreamParser<unknown>;

const MODES: Record<string, () => Promise<Mode>> = {
  shell: () => import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell),
  toml: () => import('@codemirror/legacy-modes/mode/toml').then((m) => m.toml),
  properties: () => import('@codemirror/legacy-modes/mode/properties').then((m) => m.properties),
  diff: () => import('@codemirror/legacy-modes/mode/diff').then((m) => m.diff),
  dockerfile: () => import('@codemirror/legacy-modes/mode/dockerfile').then((m) => m.dockerFile),
  ruby: () => import('@codemirror/legacy-modes/mode/ruby').then((m) => m.ruby),
  swift: () => import('@codemirror/legacy-modes/mode/swift').then((m) => m.swift),
  kotlin: () => import('@codemirror/legacy-modes/mode/clike').then((m) => m.kotlin),
  scala: () => import('@codemirror/legacy-modes/mode/clike').then((m) => m.scala),
  csharp: () => import('@codemirror/legacy-modes/mode/clike').then((m) => m.csharp),
  objectiveC: () => import('@codemirror/legacy-modes/mode/clike').then((m) => m.objectiveC),
  dart: () => import('@codemirror/legacy-modes/mode/clike').then((m) => m.dart),
  lua: () => import('@codemirror/legacy-modes/mode/lua').then((m) => m.lua),
  perl: () => import('@codemirror/legacy-modes/mode/perl').then((m) => m.perl),
  powershell: () => import('@codemirror/legacy-modes/mode/powershell').then((m) => m.powerShell),
  r: () => import('@codemirror/legacy-modes/mode/r').then((m) => m.r),
  haskell: () => import('@codemirror/legacy-modes/mode/haskell').then((m) => m.haskell),
  elm: () => import('@codemirror/legacy-modes/mode/elm').then((m) => m.elm),
  erlang: () => import('@codemirror/legacy-modes/mode/erlang').then((m) => m.erlang),
  clojure: () => import('@codemirror/legacy-modes/mode/clojure').then((m) => m.clojure),
  oCaml: () => import('@codemirror/legacy-modes/mode/mllike').then((m) => m.oCaml),
  fSharp: () => import('@codemirror/legacy-modes/mode/mllike').then((m) => m.fSharp),
  julia: () => import('@codemirror/legacy-modes/mode/julia').then((m) => m.julia),
  groovy: () => import('@codemirror/legacy-modes/mode/groovy').then((m) => m.groovy),
  protobuf: () => import('@codemirror/legacy-modes/mode/protobuf').then((m) => m.protobuf),
  cmake: () => import('@codemirror/legacy-modes/mode/cmake').then((m) => m.cmake),
  nginx: () => import('@codemirror/legacy-modes/mode/nginx').then((m) => m.nginx),
  stex: () => import('@codemirror/legacy-modes/mode/stex').then((m) => m.stex),
  mermaid: () => Promise.resolve(mermaid as Mode),
};

export async function legacyLanguage(name: string): Promise<LanguageSupport> {
  const load = MODES[name];
  if (!load) throw new Error(`no legacy mode ${name}`);
  return new LanguageSupport(StreamLanguage.define(await load()));
}

const MERMAID_KEYWORDS = new RegExp(
  '^(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|' +
    'journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4Context|sankey-beta|' +
    'xychart-beta|block-beta|packet-beta|architecture-beta|kanban|subgraph|end|direction|' +
    'participant|actor|note|over|loop|alt|else|opt|par|and|critical|break|rect|activate|' +
    'deactivate|autonumber|class|classDef|style|linkStyle|click|state|section|title|' +
    'dateFormat|axisFormat|excludes|todayMarker|commit|branch|checkout|merge|' +
    'TB|TD|BT|RL|LR|left of|right of|as)\\b',
);

/** Mermaid: diagram keywords, arrows, strings, labels in brackets, `%%` comments. */
const mermaid: StreamParser<null> = {
  name: 'mermaid',
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('%%')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"[^"]*"?/)) return 'string';
    if (stream.match(/^\|[^|]*\|?/)) return 'string';
    if (stream.match(MERMAID_KEYWORDS)) return 'keyword';
    if (stream.match(/^(?:<<?|x|o)?(?:-{2,}|={2,}|\.{1,}-|-\.+-?|~{3})(?:>>?|x|o|\))?/))
      return 'operator';
    if (stream.match(/^-+>>?|^-+[x)]/)) return 'operator';
    if (stream.match(/^[[({]+/)) {
      // A node label: up to the closing bracket on this line.
      stream.match(/^[^\])}]*/);
      stream.match(/^[\])}]+/);
      return 'string';
    }
    if (stream.match(/^\d+(?:\.\d+)?%?/)) return 'number';
    if (stream.match(/^:::?\w*/)) return 'meta';
    if (stream.match(/^[\w-]+/)) return 'variableName';
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '%%' } },
};
