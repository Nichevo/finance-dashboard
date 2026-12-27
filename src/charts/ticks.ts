/** The round figures at the side of a graph: two to five of them between `lo` and `hi`, which `fmt` writes all differently. */
export function niceTicks(lo: number, hi: number, fmt: (n: number) => string): number[] {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return Number.isFinite(lo) ? [lo] : [];
  const smallest = Math.floor(Math.log10(span / 5));
  let some: number[] = [];
  for (let power = smallest; power <= smallest + 2; power++) {
    for (const by of [1, 2, 5]) {
      const step = by * 10 ** power;
      const from = Math.ceil(lo / step), to = Math.floor(hi / step);
      if (to - from > 4) continue;
      // Steps such as 0.1 don't add up exactly, and there is no minus nought.
      const ticks = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => Number(((from + i) * step).toPrecision(12)) || 0);
      if (!some.length) some = ticks;
      if (ticks.length < 2) break;
      if (new Set(ticks.map(fmt)).size === ticks.length) return ticks;
    }
  }
  // A line that hardly moves: every label once.
  return some.filter((t, i) => some.findIndex((x) => fmt(x) === fmt(t)) === i);
}
