import { describe, expect, it } from 'vitest';
import { CONTEXT_LINES, contextMargin } from './scroll-margin';

describe('scroll context (§5.4)', () => {
  it('keeps CONTEXT_LINES lines around the cursor', () => {
    expect(contextMargin(22.4, 800)).toBe(Math.round(CONTEXT_LINES * 22.4));
  });
  it('is capped at a quarter of a short pane', () => {
    expect(contextMargin(22.4, 200)).toBe(50);
  });
  it('never goes below CodeMirror default', () => {
    expect(contextMargin(22.4, 0)).toBe(5);
  });
});
