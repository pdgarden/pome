/**
 * Frontend side of the `debug.perf` log (EDITOR_SPEC §13.1 "Measurement").
 * Lines go to the Rust log (`perf_log`) with the time they happened, on the
 * same wall clock as the Rust lines. Whether the log is on is only known once
 * `initial_document` answers: lines logged before are kept, then sent or
 * dropped.
 */
import { invoke } from '@tauri-apps/api/core';

type Line = { line: string; at: number };

let state: 'unknown' | 'on' | 'off' = 'unknown';
let pending: Line[] = [];

/** Wall-clock time (epoch ms) of a `performance.now()`-based timestamp. */
export function epochMs(t = performance.now()): number {
  return performance.timeOrigin + t;
}

function send(l: Line): void {
  if (import.meta.env.DEV) console.debug(`[perf] ${l.line}`);
  void invoke('perf_log', l).catch(() => {});
}

/** Logs a line; `t` = when it happened (`performance.now()` clock), default now. */
export function perfLog(line: string, t?: number): void {
  if (state === 'off') return;
  const l = { line, at: epochMs(t) };
  if (state === 'on') send(l);
  else pending.push(l);
}

export function perfEnabled(): boolean {
  return state === 'on';
}

export function setPerfEnabled(on: boolean): void {
  state = on ? 'on' : 'off';
  if (on) pending.forEach(send);
  pending = [];
}

/**
 * Runs `f(t)` just after the next frame is painted: `requestAnimationFrame`
 * runs before the paint, a message posted from it is handled right after.
 * `t` = `performance.now()` at that point.
 */
export function afterNextPaint(f: (t: number) => void, win: Window = window): void {
  win.requestAnimationFrame(() => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => f(win.performance.now());
    ch.port2.postMessage(null);
  });
}

/** p-th percentile (0–100) of `xs`, nearest rank. */
export function percentile(xs: readonly number[], p: number): number {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] ?? NaN;
}

export function summary(xs: readonly number[]): string {
  const f = (x: number) => x.toFixed(1);
  return `p50 ${f(percentile(xs, 50))} · p95 ${f(percentile(xs, 95))} · max ${f(percentile(xs, 100))} ms`;
}

/** Keys that change the text (what "key press to screen" is about, §13). */
export function isTypingKey(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.isComposing) return false;
  return e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter';
}

const KEY_BATCH = 500;
const KEY_REPORT_EVERY = 100;
/** One frame at 60 Hz (§13 target). */
const SLOW_KEY_MS = 16;

/**
 * Key-to-screen latency, approximated in the app: from the key event's
 * timestamp to (a) just after the next paint (`afterNextPaint`) and (b) the
 * second `requestAnimationFrame` callback (the frame after the change has
 * been painted: up to one frame late by construction). Summary every 100 keys, reset after 500.
 *
 * Limits: the OS input path before the event reaches WebKit, the compositor
 * and the display are not seen; "painted" means the web process committed the
 * frame, not photons.
 */
export function installKeyLatency(target: HTMLElement): void {
  let paint: number[] = [];
  let raf2: number[] = [];
  target.addEventListener(
    'keydown',
    (e) => {
      if (!isTypingKey(e)) return;
      const now = performance.now();
      // `timeStamp` is the platform event time when the engine provides it;
      // fall back to the handler time if it looks like another clock.
      const t0 =
        e.timeStamp > 0 && e.timeStamp <= now && now - e.timeStamp < 1000 ? e.timeStamp : now;
      afterNextPaint((t) => {
        paint.push(t - t0);
        // Slow keys with their time, to line up with `render #` lines.
        if (t - t0 > SLOW_KEY_MS) perfLog(`slow key ${(t - t0).toFixed(0)} ms`, t0);
      });
      // The second frame comes after the post-paint message: report from here.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          raf2.push(performance.now() - t0);
          report();
        }),
      );
    },
    true,
  );
  function report(): void {
    const n = raf2.length;
    if (n % KEY_REPORT_EVERY !== 0) return;
    perfLog(`keys n=${n} · to next paint ${summary(paint)} · double rAF ${summary(raf2)}`);
    if (n >= KEY_BATCH) {
      paint = [];
      raf2 = [];
    }
  }
}

/**
 * Webview features the preview relies on (§2: WebKitGTK ≥ 2.40 for MathML and
 * `:has()`; CSS Custom Highlight API or the RENDERING_SPEC §15 fallback).
 */
export function webviewFeatures(doc: Document = document): string {
  const css = doc.defaultView?.CSS;
  const has = css?.supports('selector(:has(a))') ?? false;
  const highlights = css !== undefined && 'highlights' in css;
  // MathML is laid out only if the engine supports it: a 50px `mspace`.
  const math = doc.createElementNS('http://www.w3.org/1998/Math/MathML', 'math');
  const space = doc.createElementNS('http://www.w3.org/1998/Math/MathML', 'mspace');
  space.setAttribute('width', '50px');
  space.setAttribute('height', '10px');
  math.append(space);
  math.style.position = 'absolute';
  math.style.visibility = 'hidden';
  doc.body.append(math);
  const mathml = space.getBoundingClientRect().width >= 40;
  math.remove();
  return `webview ${navigator.userAgent} · :has() ${has} · Custom Highlight API ${highlights} · MathML ${mathml}`;
}
