/**
 * Allocation drift: the holdings' mix by asset class against a target mix
 * kept in the settings tab, with what to buy or sell to get back to it.
 *
 * Settings:
 *   target_mix   "Global shares=55; NZ shares=15; Cash / term deposit=25"
 *                (percentages, or fractions; names match the holdings' asset class)
 *   drift_alert  percentage points off target before Home flags it (default 5)
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Holding } from './invest';

export interface DriftLine {
  assetClass: string;
  value: number;
  share: number;
  target: number;
  /** share − target, in fractions (0.05 = 5 points over). */
  off: number;
  /** Amount to buy (+) or sell (−) to be back on target now. */
  trade: number;
  /** Of the new money below, how much goes here. */
  fromNewMoney: number;
}

export interface Drift {
  total: number;
  lines: DriftLine[];
  /** Points off target before it counts as drifted. */
  threshold: number;
  drifted: DriftLine[];
  /** New money that would bring every class back to target without selling. */
  newMoney: number;
}

export function readTargetMix(cfg: AppConfig): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of (cfg.settings.target_mix ?? '').split(';')) {
    const [k, v] = part.split('=').map((x) => (x ?? '').trim());
    if (!k || !v) continue;
    let n = toNumber(v.replace('%', ''));
    if (!Number.isFinite(n) || n < 0) continue;
    if (n > 1 || v.includes('%')) n /= 100;
    out.set(k.toLowerCase(), n);
  }
  const sum = [...out.values()].reduce((s, x) => s + x, 0);
  if (sum > 0 && Math.abs(sum - 1) > 1e-6) for (const [k, x] of out) out.set(k, x / sum);
  return out;
}

export function drift(holdings: Holding[], cfg: AppConfig): Drift | null {
  const target = readTargetMix(cfg);
  if (!target.size) return null;
  const t = toNumber(cfg.settings.drift_alert);
  const threshold = Number.isFinite(t) && t > 0 ? (t >= 1 ? t / 100 : t) : 0.05;
  const by = new Map<string, { name: string; value: number }>();
  for (const h of holdings) {
    const name = h.assetClass || 'Other';
    const k = name.toLowerCase();
    by.set(k, { name: by.get(k)?.name ?? name, value: (by.get(k)?.value ?? 0) + h.value });
  }
  for (const k of target.keys()) if (!by.has(k)) by.set(k, { name: titleFromKey(cfg, k), value: 0 });
  const total = [...by.values()].reduce((s, x) => s + x.value, 0);
  if (total <= 0) return null;

  // Money needed so that nothing has to be sold: the class furthest over sets the new total.
  let needed = total;
  for (const [k, x] of by) {
    const tg = target.get(k) ?? 0;
    if (tg > 0) needed = Math.max(needed, x.value / tg);
  }
  const hasUntargeted = [...by].some(([k, x]) => !target.has(k) && x.value > 0);
  const newMoney = hasUntargeted ? NaN : needed - total;

  const lines: DriftLine[] = [...by].map(([k, x]) => {
    const tg = target.get(k) ?? 0;
    const share = x.value / total;
    return {
      assetClass: x.name, value: x.value, share, target: tg, off: share - tg,
      trade: tg * total - x.value,
      fromNewMoney: Number.isFinite(newMoney) ? Math.max(0, tg * needed - x.value) : 0,
    };
  }).sort((a, b) => b.target - a.target || b.value - a.value);
  return { total, lines, threshold, drifted: lines.filter((l) => Math.abs(l.off) >= threshold), newMoney };
}

/** The class name as written in target_mix, for a class with no holdings yet. */
function titleFromKey(cfg: AppConfig, k: string): string {
  const hit = (cfg.settings.target_mix ?? '').split(';').map((p) => p.split('=')[0].trim()).find((n) => n.toLowerCase() === k);
  return hit || k;
}
