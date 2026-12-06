import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canReserve } from '../../src/modules/quota/service';

describe('quota math', () => {
  it('accepts a reservation that exactly fills the quota', () => {
    expect(canReserve(100, 40, 10, 50)).toBe(true);
  });

  it('rejects a reservation that would overshoot the quota', () => {
    expect(canReserve(100, 40, 10, 51)).toBe(false);
  });

  it('counts existing reservations, not just committed usage', () => {
    expect(canReserve(100, 0, 100, 1)).toBe(false);
  });

  it('rejects any reservation when quota is zero', () => {
    expect(canReserve(0, 0, 0, 1)).toBe(false);
  });

  it('never admits more than the quota under random sequences', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000 }),
        fc.array(fc.integer({ min: 0, max: 2000 }), { maxLength: 40 }),
        (quota, amounts) => {
          let used = 0;
          let reserved = 0;
          for (const amount of amounts) {
            if (canReserve(quota, used, reserved, amount)) {
              reserved += amount;
            }
            expect(used + reserved).toBeLessThanOrEqual(quota);
            if (reserved > 0 && Math.random() < 0.3) {
              used += reserved;
              reserved = 0;
            }
          }
          return true;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('is monotonic in the requested amount', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 2000 }),
        (quota, used, reserved, amount) => {
          if (canReserve(quota, used, reserved, amount)) {
            expect(canReserve(quota, used, reserved, amount - 1)).toBe(true);
          }
          return true;
        },
      ),
      { numRuns: 200 },
    );
  });
});
