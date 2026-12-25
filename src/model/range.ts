/**
 * Range of outcomes: the Future what-if run many times with returns that go up
 * and down from year to year instead of one fixed return. Each run draws a
 * yearly return from a normal distribution with the what-if's return as its
 * average and `whatif_volatility` (setting, default 15%) as its spread, so
 * the order of good and bad years (sequence risk) shows up.
 *
 * A fixed seed keeps the answer the same from one look to the next.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Plan, SimOptions } from './future';
import { project } from './future';
import type { Assumptions } from './scenario';

export interface Band {
  age: number;
  /** 10th, 50th and 90th percentile of the balance at that age. */
  low: number;
  mid: number;
  high: number;
}

export interface OutcomeRange {
  runs: number;
  volatility: number;
  /** Share of runs where the money lasts to the end of the plan. */
  success: number;
  bands: Band[];
  /** Median age the money runs out, among the runs where it does. */
  typicalRunsOut: number | null;
  /** 10th, 50th and 90th percentile of the amount at the end. */
  atEnd: { low: number; mid: number; high: number };
}

/** Small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normal(rand: () => number): number {
  const u = Math.max(rand(), 1e-12), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function volatilityOf(cfg: AppConfig): number {
  const v = toNumber(cfg.settings.whatif_volatility);
  return Number.isFinite(v) && v >= 0 ? v : 0.15;
}

export function outcomeRange(plan: Plan, a: Assumptions, cfg: AppConfig, runs = 500, seed = 12345, extra: SimOptions = {}): OutcomeRange {
  const vol = volatilityOf(cfg);
  const rand = rng(seed);
  const n = plan.years.length - plan.start;
  const paths: number[][] = [];
  const outs: number[] = [];
  let lasts = 0;
  for (let k = 0; k < runs; k++) {
    const draws = Array.from({ length: n }, () => Math.max(-0.6, a.ret + vol * normal(rand)));
    const o = project(plan, a, cfg, { ...extra, returns: (t) => draws[t] ?? a.ret });
    paths.push(o.path.map((p) => p.balance));
    if (o.runsOut == null) lasts++;
    else outs.push(o.runsOut);
  }
  const ages = plan.years.slice(plan.start).map((y) => y.age);
  const bands = ages.map((age, i) => {
    const col = paths.map((p) => p[i]).sort((x, y) => x - y);
    return { age, low: quantile(col, 0.1), mid: quantile(col, 0.5), high: quantile(col, 0.9) };
  });
  const ends = paths.map((p) => p[p.length - 1]).sort((x, y) => x - y);
  outs.sort((x, y) => x - y);
  return {
    runs, volatility: vol, success: runs ? lasts / runs : 0, bands,
    typicalRunsOut: outs.length ? outs[Math.floor(outs.length / 2)] : null,
    atEnd: { low: quantile(ends, 0.1), mid: quantile(ends, 0.5), high: quantile(ends, 0.9) },
  };
}
