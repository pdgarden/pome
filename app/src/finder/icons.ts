/** The finder's 16 px line icons (FINDER_SPEC §11), in `currentColor`. */
import { iconKind, type IconKind } from './logic';

const PAGE =
  '<path d="M4.25 1.75h4.9l3.1 3.1v8.4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1z"/>' +
  '<path d="M9 1.9V5h3.1"/>';

/** Constant markup only: never a file name. */
const SHAPES: Record<IconKind, string> = {
  folder:
    '<path d="M1.75 4.25a1 1 0 0 1 1-1h3.1l1.6 1.75h5.8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z"/>',
  markdown: `${PAGE}<path d="M5.4 11.5V8l1.6 2 1.6-2v3.5"/>`,
  text: `${PAGE}<path d="M5.5 7.5h4.5M5.5 9.5h4.5M5.5 11.5h2.5"/>`,
  code: `${PAGE}<path d="M6.5 7.5l-1.6 2 1.6 2M9 7.5l1.6 2-1.6 2"/>`,
  image:
    '<path d="M2.75 3.25h10.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z"/>' +
    '<path d="M2 11.25l3.5-3.5 2.75 2.75 1.75-1.75 4 3.5"/><circle cx="10.6" cy="6" r=".75"/>',
  other: PAGE,
};

export function fileIcon(name: string, isDir: boolean): HTMLElement {
  const span = document.createElement('span');
  span.className = 'finder-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" ' +
    `stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${SHAPES[iconKind(name, isDir)]}</svg>`;
  return span;
}
