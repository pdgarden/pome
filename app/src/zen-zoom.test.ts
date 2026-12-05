import { describe, expect, it } from 'vitest';
import { DoubleEscape } from './zen';
import { clampZoom, zoomLabel, zoomStep } from './zoom';

describe('DoubleEscape', () => {
  it('two presses within 500 ms', () => {
    let t = 0;
    const d = new DoubleEscape(() => t);
    expect(d.press()).toBe(false);
    t = 400;
    expect(d.press()).toBe(true);
    // A third press starts a new pair.
    t = 450;
    expect(d.press()).toBe(false);
    t = 1000;
    expect(d.press()).toBe(false);
    t = 1600;
    expect(d.press()).toBe(false);
    d.reset();
    t = 1700;
    expect(d.press()).toBe(false);
    t = 1800;
    expect(d.press()).toBe(true);
  });
});

describe('zoom', () => {
  it('steps of ×1.1, back to 100 %', () => {
    expect(zoomStep(1, 1)).toBe(1.1);
    expect(zoomStep(1, 3)).toBe(1.331);
    expect(zoomStep(zoomStep(zoomStep(1, 1), 1), -2)).toBe(1);
    expect(zoomStep(1, -1)).toBe(0.9091);
  });

  it('clamped to 50–300 %', () => {
    let z = 1;
    for (let i = 0; i < 30; i++) z = zoomStep(z, 1);
    expect(z).toBe(3);
    for (let i = 0; i < 40; i++) z = zoomStep(z, -1);
    expect(z).toBe(0.5);
    expect(clampZoom('x')).toBe(1);
    expect(clampZoom(-2)).toBe(1);
    expect(clampZoom(9)).toBe(3);
    expect(zoomLabel(1.331)).toBe('133 %');
  });
});
