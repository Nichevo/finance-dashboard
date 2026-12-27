import { describe, expect, it } from 'vitest';
import { niceTicks } from './ticks';

const k = (n: number) => `${(n / 1000).toFixed(n % 1000 && Math.abs(n) < 9950 ? 1 : 0)}k`;

describe('the figures at the side of a graph', () => {
  it('are round ones', () => {
    expect(niceTicks(12_000, 153_000, k)).toEqual([50_000, 100_000, 150_000]);
    expect(niceTicks(-3200, 4100, k)).toEqual([-2000, 0, 2000, 4000]);
    expect(niceTicks(0.92, 1.31, (n) => n.toFixed(1))).toEqual([1, 1.1, 1.2, 1.3]);
  });

  it('are two to five of them, whatever the size', () => {
    for (let span = 0.01; span < 1e8; span *= 1.37) {
      for (const lo of [0, -span / 3, span * 7.77]) {
        const ticks = niceTicks(lo, lo + span, String);
        expect(ticks.length).toBeGreaterThanOrEqual(2);
        expect(ticks.length).toBeLessThanOrEqual(5);
        expect(Math.min(...ticks)).toBeGreaterThanOrEqual(lo - span * 1e-9);
        expect(Math.max(...ticks)).toBeLessThanOrEqual((lo + span) * (1 + 1e-9));
      }
    }
  });

  it('never say the same thing twice', () => {
    // 15,500 would be another 16k.
    expect(niceTicks(14_900, 17_100, k)).toEqual([15_000, 16_000, 17_000]);
    expect(niceTicks(100.1, 100.4, (n) => n.toFixed(0))).toHaveLength(1);
    expect(Object.is(niceTicks(-10, 10, String).find((t) => t === 0), 0)).toBe(true);
  });

  it('cope with a line that isn’t one', () => {
    expect(niceTicks(5, 5, String)).toEqual([5]);
    expect(niceTicks(Infinity, -Infinity, String)).toEqual([]);
  });
});
