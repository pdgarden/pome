/** The finder's commands (`src-tauri/src/finder/commands.rs`). */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { Span } from './logic';

export interface Entry {
  /** Relative to the root, `/`-separated. */
  path: string;
  name: string;
  isDir: boolean;
  /** Opens in pome; other files go to their default app. */
  text: boolean;
  /** Folders: listed files below, `null` when not known. */
  count: number | null;
  /** Reached only because its path was typed. */
  hidden: boolean;
  /** Open in a tab of this window. */
  open: boolean;
  /** What matched, in `path` (Fuzzy) or `name` (Path). */
  spans: Span[];
}

export interface Status {
  indexing: boolean;
  /** Not indexed until a name is searched everywhere (home folder). */
  waiting: boolean;
  /** Files of listed types. */
  listed: number;
  files: number;
  truncated: boolean;
}

export type Rows =
  | { mode: 'recent'; entries: Entry[] }
  | { mode: 'fuzzy'; entries: Entry[] }
  | {
      mode: 'path';
      /** The folder shown; `null` when the query leaves the root. */
      dir: string | null;
      filter: string;
      parent: string | null;
      parentEntries: Entry[];
      entries: Entry[];
      message: string | null;
    };

/** What a query would create. */
export interface Plan {
  path: string;
  isDir: boolean;
}

/** `create`: when the query names nothing that exists. */
export type Reply = Rows & { create: Plan | null; status: Status };

/** Where a file is in the finder. */
export interface Place {
  dir: string;
  /** The file to select; `null`: only its folder. */
  file: string | null;
  /** The folder's list shows the file. */
  listed: boolean;
}

export type Preview =
  | { kind: 'text'; text: string; truncated: boolean }
  | { kind: 'file'; size: number; modified: number | null }
  | { kind: 'folder'; entries: Entry[]; total: number; count: number | null };

export interface FinderApi {
  /** `search`: everywhere, else browsed. */
  query: (
    query: string,
    search: boolean,
    showAll: boolean,
    current: string | null,
    open: string[],
  ) => Promise<Reply>;
  /** A folder lists what its column would (`showAll`: All files is on). */
  preview: (path: string, showAll: boolean) => Promise<Preview>;
  /** The absolute path to open a row with; rejects when the file is gone. */
  path: (path: string, open: string[]) => Promise<string>;
  /** `false`: the OS would run it, so it was shown in the file manager. */
  openExternal: (path: string) => Promise<boolean>;
  /** Creates what the query names; rejects with the reason. */
  create: (query: string) => Promise<Plan>;
  /**
   * The folder of `file`, or `dir` without one (absolute); outside the root,
   * the window's root changes first (`root`).
   */
  place: (
    file: string | null,
    dir: string,
    showAll: boolean,
  ) => Promise<(Place & { root: string | null }) | null>;
  /** The past queries on this root, the last one first. */
  history: () => Promise<string[]>;
  record: (query: string) => Promise<void>;
  /** The root's files or the index changed. */
  onChange: (f: () => void) => void;
}

export const api: FinderApi = {
  query: (query, search, showAll, current, open) =>
    invoke('finder_query', { query, search, showAll, current, open }),
  preview: (path, showAll) => invoke('finder_preview', { path, showAll }),
  path: (path, open) => invoke('finder_path', { path, open }),
  openExternal: (path) => invoke('finder_open_external', { path }),
  create: (query) => invoke('finder_create', { query }),
  place: (file, dir, showAll) => invoke('finder_place', { file, dir, showAll, changeRoot: true }),
  history: () => invoke('finder_history'),
  record: (query) => invoke('finder_record', { query }),
  // On the window: a global listener hears the events of every window.
  onChange: (f) => void getCurrentWebviewWindow().listen('finder-changed', f),
};
