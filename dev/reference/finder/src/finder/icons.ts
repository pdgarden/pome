/** The finder's file and folder icons: 16×16 inline SVGs drawn in `currentColor`. */
import { iconKind, type IconKind } from './logic';

const PAGE =
  'M4.25 1.75h4.9l3.1 3.1v8.4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1z';
const CORNER = '<path d="M9 1.9V5h3.1"/>';
const page = `<path d="${PAGE}"/>`;

/** Constant markup only: never put a file name in here. */
const SHAPES: Record<IconKind, string> = {
  dir: '<path fill="currentColor" stroke="none" d="M1.75 4.25a1 1 0 0 1 1-1h3.1l1.6 1.75h5.8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z"/>',
  md: page + CORNER,
  text: `${page}<path d="M5.5 7h4.5M5.5 9.25h4.5M5.5 11.5h2.5"/>`,
  code: `${page}<path d="M6.5 7.25L4.9 9.25l1.6 2M9 7.25l1.6 2-1.6 2"/>`,
  image:
    '<path d="M2.75 3.25h10.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z"/>' +
    '<path d="M2 11.25l3.5-3.5 2.75 2.75 1.75-1.75 4 3.5"/>' +
    '<circle cx="10.6" cy="6" r="1" fill="currentColor" stroke="none"/>',
  other: `<path stroke-dasharray="2 2" stroke-linecap="butt" d="${PAGE}"/>${CORNER}`,
};

export function fileIcon(name: string, isDir: boolean): HTMLElement {
  const kind = iconKind(name, isDir);
  const span = document.createElement('span');
  span.className = `finder-icon ${kind}`;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" ' +
    `stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${SHAPES[kind]}</svg>`;
  return span;
}
