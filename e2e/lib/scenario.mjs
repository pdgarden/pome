// What a scenario of `e2e/macos/` gets: its own folder of documents and
// helpers to open them in the app under test, send keys and check the disk
// and the `debug.perf` log.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { frontmost, KEY, keyCode, keystroke, sleep } from './macos.mjs';

export class Skip extends Error {
  skip = true;
}

export function assert(cond, message) {
  if (!cond) throw new Error(message);
}

/** Polls `f()` until it returns a truthy value; throws `message` after `ms`. */
export async function until(f, message, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error(message);
    await sleep(50);
  }
}

export function context(pome, dir) {
  const path = (name) => join(dir, name);
  const ctx = {
    pome,
    dir,
    path,
    KEY,
    keystroke,
    keyCode,
    sleep,
    assert,
    until,
    skip: (why) => {
      throw new Skip(why);
    },
    /** Writes a document; returns its absolute path. */
    file(name, text) {
      writeFileSync(path(name), text);
      return path(name);
    },
    read: (name) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : undefined),

    /**
     * Launches the app on `args` (absolute paths), waits for `ready` in the
     * log and brings its window to the front.
     */
    async open(args, ready = /^preview first paint/, cwd = undefined) {
      const run = pome.launch(args, cwd);
      await pome.log.waitFor(run.from, ready, 20_000);
      await sleep(400);
      frontmost(run.child.pid);
      await sleep(300);
      return { ...run, pid: run.child.pid };
    },

    /** Log offset now: lines after it are the ones caused by what follows. */
    mark: () => pome.log.size(),
    waitLog: (from, pattern, ms = 5000) => pome.log.waitFor(from, pattern, ms),
    logLines: (from) => pome.log.lines(from),

    /** `Cmd+S`, then waits until `name` on disk satisfies `ok(text)`. */
    async save(name, ok, what = 'saved text') {
      keystroke('s', ['command']);
      return until(
        () => {
          const t = ctx.read(name);
          return t !== undefined && ok(t) && t;
        },
        `${name}: ${what} not on disk after Cmd+S (got ${JSON.stringify(ctx.read(name)?.slice(0, 80))})`,
      );
    },

    /** Moves the cursor to the end of the document (`Cmd+End`). */
    async toEnd() {
      keyCode(KEY.end, ['command']);
      await sleep(150);
    },

    /** Moves the cursor to the start of the document (`Cmd+Home`). */
    async toStart() {
      keyCode(KEY.home, ['command']);
      await sleep(150);
    },
  };
  return ctx;
}
