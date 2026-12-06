import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerClock } from '../../src/lib/format/clock';
import { formatCountdown } from '../../src/lib/format';

afterEach(() => {
  vi.useRealTimers();
});

describe('ServerClock', () => {
  it('applies the server Date header as an offset', () => {
    const clock = new ServerClock();
    const header = new Date(Date.now() + 5000).toUTCString();
    clock.applyDateHeader(header);
    expect(clock.offset()).toBeGreaterThan(3500);
    expect(clock.offset()).toBeLessThan(6500);
    expect(clock.now()).toBeGreaterThan(Date.now() + 3500);
  });

  it('ignores missing or invalid headers', () => {
    const clock = new ServerClock();
    clock.applyDateHeader(undefined);
    clock.applyDateHeader('not-a-date');
    expect(clock.offset()).toBe(0);
  });
});

describe('countdown formatting', () => {
  it('always produces numeric text for reduced-motion users', () => {
    expect(formatCountdown(0)).toBe('now');
    expect(formatCountdown(9)).toMatch(/^\d+s$/);
    expect(formatCountdown(61)).toMatch(/^\d+m \d{2}s$/);
  });
});
