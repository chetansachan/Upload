import { describe, expect, it } from 'vitest';
import tokens from '../../design-system/tokens/tokens.json';
import { dur, ease, stagger } from '../../src/motion/tokens';

function rgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((character) => character + character).join('') : clean;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16) / 255) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const color = (path: string): string =>
  path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], tokens.color) as string;

describe('token contrast', () => {
  const base = color('surface.base');
  const strong = color('surface.strong');
  const raised = color('surface.raised');
  const muted = color('surface.muted');

  it('meets AA for required text and indicator pairs', () => {
    const pairs: Array<[string, string, string]> = [
      ['primary text on strong', color('text.primary'), strong],
      ['secondary text on strong', color('text.secondary'), strong],
      ['link text on strong', color('text.tertiary'), strong],
      ['primary text on muted', color('text.primary'), muted],
      ['primary text on raised', color('text.primary'), raised],
      ['action label on base', color('text.inverse'), base],
      ['danger on strong', color('feedback.danger'), strong],
      ['warning on strong', color('feedback.warning'), strong],
    ];
    for (const [label, foreground, background] of pairs) {
      expect(ratio(foreground, background), label).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('documents the prohibited combinations that fail AA', () => {
    expect(ratio(color('text.inverse'), raised)).toBeLessThan(4.5);
    expect(ratio(color('text.secondary'), base)).toBeLessThan(4.5);
  });
});

describe('motion tokens', () => {
  it('derives seconds from the token source', () => {
    const seconds = (ms: string) => Number.parseFloat(ms) / 1000;
    expect(dur).toEqual({
      instant: seconds(tokens.motion.duration.instant),
      fast: seconds(tokens.motion.duration.fast),
      base: seconds(tokens.motion.duration.base),
      slow: seconds(tokens.motion.duration.slow),
    });
    expect(ease.standard).toBe('power2.out');
    expect(ease.exit).toBe('power2.in');
    expect(stagger.each).toBeCloseTo(0.024);
  });
});
