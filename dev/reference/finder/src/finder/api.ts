/** Typed wrappers around the finder's Tauri commands (spec §13). */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface Entry {
  path: string;
  name: string;
  isDir: boolean;
  isMarkdown: boolean;
  /** Char indices into `path` (Recent / Fuzzy) or `name` (Path mode). */
  matchIndices: number[];
  /** Folders: markdown files somewhere below (null: a file, or still indexing). */
  mdCount: number | null;
}

export interface CreatePlan {
  path: string;
  isDir: boolean;
  exists: boolean;
  error: string | null;
}

export type QueryResult =
  | { mode: 'recent'; entries: Entry[] }
  | { mode: 'fuzzy'; entries: Entry[]; create: CreatePlan | null }
  | {
      mode: 'path';
      dir: string | null;
      filter: string;
      parent: string | null;
      parentEntries: Entry[];
      entries: Entry[];
      message: string | null;
      create: CreatePlan | null;
    };

export type Preview =
  | { kind: 'markdown'; text: string; truncated: boolean; modified: number }
  | { kind: 'file'; size: number; modified: number }
  | { kind: 'dir'; entries: Entry[]; mdCount: number | null };

export type Created = { kind: 'file'; path: string } | { kind: 'dir'; path: string };

export interface IndexStatus {
  indexing: boolean;
  fileCount: number;
  markdownCount: number;
  truncated: boolean;
}

export interface Init {
  root: string;
  rootName: string;
  initialFile: string | null;
  pick: boolean;
}

export const api = {
  init: () => invoke<Init>('finder_init'),
  query: (query: string, showAll: boolean, current: string | null) =>
    invoke<QueryResult>('finder_query', { query, showAll, current }),
  preview: (path: string) => invoke<Preview>('finder_preview', { path }),
  create: (query: string) => invoke<Created>('finder_create', { query }),
  recordOpen: (path: string) => invoke<void>('finder_record_open', { path }),
  status: () => invoke<IndexStatus>('finder_status'),
  readFile: (path: string) => invoke<string>('finder_read_file', { path }),
  openExternal: (path: string) => invoke<void>('finder_open_external', { path }),
  pick: (path: string | null) => invoke<void>('finder_pick', { path }),
  onIndexChanged: (f: () => void): Promise<UnlistenFn> => listen('finder://index-changed', f),
};
