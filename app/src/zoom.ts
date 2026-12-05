/**
 * UI zoom (EDITOR_SPEC §13.5): the whole window (shell, editor, preview
 * iframe) through the webview's zoom, by steps of ×1.1 as VS Code, 50–300 %.
 */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
const STEP = 1.1;

/** A factor from the state file, made safe (`1` when absent or wrong). */
export function clampZoom(z: unknown): number {
  if (typeof z !== 'number' || !Number.isFinite(z) || z <= 0) return 1;
  return Math.min(Math.max(z, ZOOM_MIN), ZOOM_MAX);
}

/**
 * The next factor `steps` steps away (`+1` in, `-1` out): a whole power of
 * 1.1, so in then out comes back exactly to 100 %.
 */
export function zoomStep(z: number, steps: number): number {
  const level = Math.round(Math.log(clampZoom(z)) / Math.log(STEP)) + steps;
  const next = Number(STEP ** level).toFixed(4);
  return clampZoom(Number(next));
}

/** `110 %` for the toast. */
export function zoomLabel(z: number): string {
  return `${Math.round(z * 100)} %`;
}
