/**
 * Drawing a render block in the main window (RICH_SPEC §5, §10): the
 * sanitized HTML of the render (never the source), its images pointed at
 * `pome-file://` (remote ones held back as the Preview does), formulas by
 * Temml, diagrams by Mermaid into a shadow root (their `<style>` would
 * restyle the editor otherwise, as in the Preview, 13).
 */
import { type MermaidTheme } from '../../preview/mermaid';
import { rewriteResources } from '../../preview/resources';
import type { ResourceResolver } from '../bridge';
import type { Drawn, Engines } from './engines';

/** What drawing needs from the window. */
export interface DrawEnv {
  engines: Engines;
  /** Remote images held back (`preview.remoteImages: "block"`, not loaded in this window). */
  blockRemote: () => boolean;
  mermaidTheme: () => MermaidTheme;
  /** "Load remote images" (the window's choice, as the Preview's banner). */
  loadRemoteImages: () => void;
}

/** Layout of the SVG inside its shadow root (the editor's styles don't reach it). */
const SHADOW_STYLE = '<style>:host{display:block}svg{max-width:100%;height:auto}</style>';

/** The formulas of `root` (`.math[data-math]` written by the render). */
export function drawMath(root: ParentNode, env: DrawEnv, changed: () => void): void {
  for (const m of root.querySelectorAll<HTMLElement>('.math[data-math]')) {
    const display = m.tagName === 'DIV' || m.dataset.math === 'display';
    const tex = m.textContent;
    const apply = (r: Drawn): void => {
      m.dataset.drawn = '';
      if ('html' in r) {
        // Temml's output from text with `trust: false`: MathML only.
        m.innerHTML = r.html;
        m.classList.remove('math-error');
        m.removeAttribute('title');
      } else {
        m.classList.add('math-error');
        m.title = r.error;
      }
    };
    const r = env.engines.tex(tex, display, () => {
      const again = env.engines.tex(tex, display);
      if (again && m.isConnected) {
        apply(again);
        changed();
      }
    });
    if (r) apply(r);
  }
}

/** Puts a drawn SVG in `holder` (a shadow root of its own). */
export function showSvg(holder: HTMLElement, svg: string): void {
  const root = holder.shadowRoot ?? holder.attachShadow({ mode: 'open' });
  // Mermaid's SVG (strict mode: its own DOMPurify pass, no HTML labels).
  root.innerHTML = SHADOW_STYLE + svg;
}

/** The drawn `<svg>` of a diagram box, or `null`. */
export function svgOf(box: Element): SVGSVGElement | null {
  const svg = box.querySelector('.mermaid-svg')?.shadowRoot?.querySelector('svg');
  return svg instanceof SVGSVGElement ? svg : null;
}

/**
 * Draws the diagram of `source` into `box` (a `div.mermaid`): at once from
 * the cache, else when Mermaid is done. A failed diagram keeps the last good
 * one if `box` had one (`keep`), else shows its source muted, the message as
 * a tooltip (as the Preview).
 */
export function drawDiagram(
  box: HTMLElement,
  source: string,
  env: DrawEnv,
  changed: () => void,
  keep = false,
): void {
  const theme = env.mermaidTheme();
  box.dataset.source = source;
  const apply = (r: Drawn): void => {
    // A newer source was asked for meanwhile (updated widget).
    if (box.dataset.source !== source) return;
    let holder = box.querySelector<HTMLElement>(':scope > .mermaid-svg');
    const src = box.querySelector<HTMLElement>(':scope > pre.mermaid-src');
    if ('error' in r) {
      box.title = r.error;
      box.classList.add('failed');
      if (holder && keep) return;
      holder?.remove();
      if (src) src.hidden = false;
      box.classList.remove('drawn');
      return;
    }
    if (!holder) {
      holder = document.createElement('div');
      holder.className = 'mermaid-svg';
      box.append(holder);
    }
    showSvg(holder, r.html);
    if (src) src.hidden = true;
    box.classList.remove('failed');
    box.removeAttribute('title');
    box.classList.add('drawn');
  };
  const hit = env.engines.cachedDiagram(source, theme);
  if (hit) {
    apply(hit);
    return;
  }
  void env.engines.diagram(source, theme).then((r) => {
    apply(r);
    changed();
  });
}

/** A blocked remote image or player's placeholder action: "Load remote images" (§7). */
function remotePlaceholders(root: HTMLElement, env: DrawEnv): void {
  for (const el of root.querySelectorAll('.remote-blocked')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-rich-remote';
    b.textContent = 'Load remote images';
    const held = el.matches('[data-remote-src]') ? el : el.querySelector('[data-remote-src]');
    b.title = (held ?? el).getAttribute(held ? 'data-remote-src' : 'data-remote-poster') ?? '';
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      env.loadRemoteImages();
    });
    el.after(b);
  }
}

/**
 * The DOM of a render block: its sanitized HTML, resources rewritten, math
 * and diagrams drawn. `changed` is called when something drew later (the
 * editor measures again).
 */
export function drawHtml(
  html: string,
  className: string,
  env: DrawEnv,
  res: ResourceResolver,
  changed: () => void,
): HTMLElement {
  const box = document.createElement('div');
  box.className = className;
  // Parsed inert first (a `<template>`): images are rewritten before any load.
  const t = document.createElement('template');
  t.innerHTML = html;
  rewriteResources(t.content, res, { blockRemote: env.blockRemote() });
  box.append(t.content);
  remotePlaceholders(box, env);
  drawMath(box, env, changed);
  for (const d of box.querySelectorAll<HTMLElement>('div.mermaid')) {
    const src = d.querySelector(':scope > pre.mermaid-src');
    if (src) drawDiagram(d, src.textContent, env, changed);
  }
  return box;
}
