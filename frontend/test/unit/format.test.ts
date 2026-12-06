import { describe, expect, it } from 'vitest';
import { formatBytes, formatCountdown, formatEta, formatPercent, formatSpeed, middleEllipsis } from '../../src/lib/format';

describe('formatBytes', () => {
  it('formats common sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1_572_864)).toBe('1.5 MB');
    expect(formatBytes(312 * 1024 * 1024)).toBe('312 MB');
  });

  it('handles invalid values', () => {
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
  });
});

describe('formatSpeed / formatEta', () => {
  it('formats speed', () => {
    expect(formatSpeed(12 * 1024 * 1024)).toBe('12 MB/s');
    expect(formatSpeed(undefined)).toBe('');
  });

  it('formats ETAs', () => {
    expect(formatEta(20)).toBe('about 20 s left');
    expect(formatEta(125)).toBe('about 2 min left');
    expect(formatEta(0.4)).toBe('almost done');
    expect(formatEta(undefined)).toBe('');
  });
});

describe('formatCountdown', () => {
  it('formats countdowns numerically', () => {
    expect(formatCountdown(0)).toBe('now');
    expect(formatCountdown(25)).toBe('25s');
    expect(formatCountdown(125)).toBe('2m 05s');
  });
});

describe('formatPercent', () => {
  it('rounds to whole percentages', () => {
    expect(formatPercent(0.726)).toBe('73%');
  });
});

describe('middleEllipsis', () => {
  it('keeps the extension while shortening long names', () => {
    const result = middleEllipsis('quarterly-report-for-the-fourth-quarter-2026.pdf', 28);
    expect(result.endsWith('.pdf')).toBe(true);
    expect(result).toContain('…');
    expect(result.length).toBeLessThanOrEqual(28);
  });

  it('leaves short names alone', () => {
    expect(middleEllipsis('short.png')).toBe('short.png');
  });
});
