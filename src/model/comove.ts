/**
 * Moving together, and when that breaks: how closely a share (or sector) follows another line from
 * weekly returns, and whether the latest week or month is unusually out of step. Pure, so it runs in tests.
 *
 * "Gap" is the share's move minus what the other line's move alone would explain (beta × its move).
 * A gap is "unusual" when it is bigger than about 95% of the same-length gaps in the past.
 */
import { weekly } from './glance';
import type { PriceHistory } from './price';

const DAY = 864e5;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export interface Together {
  /** Correlation of weekly returns, −1 to 1. */
  corr: number;
  beta: number;
  weeks: number;
  /** Weekly gaps (share − beta × other), oldest first, with the Monday of each week. */
  gaps: { week: string; gap: number; a: number; b: number }[];
}

/** Weekly return pairs over up to `years`, on weeks both lines have. Null with under 40 shared weeks. */
export function together(a: PriceHistory | null, b: PriceHistory | null, years = 2): Together | null {
  if (!a?.closes.length || !b?.closes.length) return null;
  const last = a.dates[a.dates.length - 1];
  const from = new Date(t(last) - years * 365.25 * DAY).toISOString().slice(0, 10);
  const wa = weekly(a, from), wb = weekly(b, from);
  const weeks = [...wa.keys()].filter((k) => wb.has(k)).sort();
  const ra: number[] = [], rb: number[] = [], ws: string[] = [];
  for (let i = 1; i < weeks.length; i++) {
    const x = wa.get(weeks[i])! / wa.get(weeks[i - 1])! - 1, y = wb.get(weeks[i])! / wb.get(weeks[i - 1])! - 1;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    ra.push(x); rb.push(y); ws.push(weeks[i]);
  }
  if (ra.length < 40) return null;
  const ma = ra.reduce((s, x) => s + x, 0) / ra.length, mb = rb.reduce((s, x) => s + x, 0) / rb.length;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < ra.length; i++) { cov += (ra[i] - ma) * (rb[i] - mb); va += (ra[i] - ma) ** 2; vb += (rb[i] - mb) ** 2; }
  if (!(va > 0) || !(vb > 0)) return null;
  const beta = cov / vb;
  return { corr: cov / Math.sqrt(va * vb), beta, weeks: ra.length, gaps: ra.map((x, i) => ({ week: ws[i], gap: x - beta * rb[i], a: x, b: rb[i] })) };
}

export interface OutOfStep {
  /** The share's and the other line's moves over the last `n` weeks, and the gap. */
  a: number;
  b: number;
  gap: number;
  /** Share of past `n`-week gaps smaller than this one (0 to 1). */
  rank: number;
  corr: number;
  weeks: number;
}

/**
 * The latest `n`-week gap against all earlier ones of the same length. Only for lines that usually
 * move together (correlation at least `minCorr`); `unusual` when the gap beats `level` of the past.
 */
export function outOfStep(tg: Together | null, n = 1, minCorr = 0.5, level = 0.95): (OutOfStep & { unusual: boolean }) | null {
  if (!tg || tg.corr < minCorr || tg.gaps.length < n + 20) return null;
  const sums: { gap: number; a: number; b: number }[] = [];
  for (let i = n - 1; i < tg.gaps.length; i++) {
    let g = 0, a = 1, b = 1;
    for (let j = i - n + 1; j <= i; j++) { g += tg.gaps[j].gap; a *= 1 + tg.gaps[j].a; b *= 1 + tg.gaps[j].b; }
    sums.push({ gap: g, a: a - 1, b: b - 1 });
  }
  const now = sums[sums.length - 1];
  const past = sums.slice(0, -1).map((x) => Math.abs(x.gap));
  const rank = past.filter((x) => x < Math.abs(now.gap)).length / past.length;
  return { ...now, rank, corr: tg.corr, weeks: tg.weeks, unusual: rank >= level };
}

/** Plain-English strength of a correlation. */
export function closeness(corr: number): string {
  return corr >= 0.8 ? 'very closely' : corr >= 0.6 ? 'closely' : corr >= 0.4 ? 'loosely' : 'hardly';
}

/**
 * A sector line from several shares: each rebased to 100 on the first date they all share, averaged
 * equally on those common dates. Null with fewer than `min` shares.
 */
export function basket(hs: (PriceHistory | null)[], symbol = 'BASKET', min = 2): PriceHistory | null {
  const ok = hs.filter((h): h is PriceHistory => !!h && h.closes.length > 20);
  if (ok.length < min) return null;
  const maps = ok.map((h) => new Map(h.dates.map((d, i) => [d, h.closes[i]] as const)));
  const dates = ok[0].dates.filter((d) => maps.every((m) => m.has(d)));
  if (dates.length < 20) return null;
  const base = maps.map((m) => m.get(dates[0])!);
  const closes = dates.map((d) => maps.reduce((s, m, i) => s + (m.get(d)! / base[i]) * 100, 0) / maps.length);
  return { symbol, currency: ok[0].currency, dates, closes };
}

/** The S&P 500 sector fund for a sector name (GICS words or close to them), or ''. */
export function sectorFund(sector: string | undefined): string {
  const s = (sector ?? '').toLowerCase();
  const table: [RegExp, string][] = [
    [/tech|software|semiconductor/, 'XLK'], [/communic|media|telecom/, 'XLC'], [/discretionary|retail|auto|leisure/, 'XLY'],
    [/staples|food|beverage|household/, 'XLP'], [/financ|bank|insur/, 'XLF'], [/industr|transport|aero|defen/, 'XLI'],
    [/health|pharma|medic|biotech/, 'XLV'], [/energy|oil|gas/, 'XLE'], [/material|mining|chemical|metal/, 'XLB'],
    [/real estate|reit|property/, 'XLRE'], [/utilit|electric|power/, 'XLU'],
  ];
  return table.find(([re]) => re.test(s))?.[1] ?? '';
}

export interface Step {
  label: string;
  corr: number;
  week: (OutOfStep & { unusual: boolean }) | null;
  month: (OutOfStep & { unusual: boolean }) | null;
}

/** The week and month checks for one comparison line. */
export function step(label: string, tg: Together | null): Step | null {
  if (!tg) return null;
  return { label, corr: tg.corr, week: outOfStep(tg, 1), month: outOfStep(tg, 4) };
}

const pc = (x: number) => `${Math.abs(x * 100).toFixed(1)}%`;

/**
 * The plain-English flag for the most unusual out-of-step period, or null when nothing is unusual.
 * e.g. "Out of step this month: down 6.0% while Health care peers rose 1.2%. It usually moves closely with them; a gap this big came in fewer than 1 in 20 past months."
 */
export function stepText(s: Step | null): { text: string; span: 'week' | 'month'; gap: number } | null {
  if (!s) return null;
  const pick = [s.month, s.week].filter((x): x is NonNullable<typeof x> => !!x?.unusual).sort((a, b) => b.rank - a.rank)[0];
  if (!pick) return null;
  const span = pick === s.month ? 'month' : 'week';
  const dir = (x: number) => (x >= 0 ? 'up' : 'down');
  const rose = (x: number) => (x >= 0 ? 'rose' : 'fell');
  const odds = pick.rank >= 0.99 ? 'its biggest gap in the period measured' : `a gap this big came in fewer than 1 in ${Math.max(2, Math.round(1 / (1 - pick.rank)))} past ${span}s`;
  return {
    span, gap: pick.gap,
    text: `Out of step this ${span}: ${dir(pick.a)} ${pc(pick.a)} while ${s.label} ${rose(pick.b)} ${pc(pick.b)}. It usually moves ${closeness(s.corr)} with ${s.label.startsWith('the ') ? 'it' : 'them'}; ${odds}.`,
  };
}

/**
 * Pairs of lines that usually move closely together (correlation at least `minCorr`) but split in
 * the latest week or month, most unusual first. With 55 sector pairs a 1-in-20 gap turns up by
 * chance, so pairs need a gap bigger than 98% of past ones.
 */
export function pairsOutOfStep(lines: { label: string; h: PriceHistory | null }[], years = 1, minCorr = 0.7): { a: string; b: string; corr: number; span: 'week' | 'month'; moveA: number; moveB: number; rank: number; text: string }[] {
  const out: ReturnType<typeof pairsOutOfStep> = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const tg = together(lines[i].h, lines[j].h, years);
      const s = tg ? step(lines[j].label, tg) : null;
      const pick = s && tg && tg.corr >= minCorr ? [s.month, s.week].filter((x): x is NonNullable<typeof x> => !!x?.unusual && x.rank >= 0.98).sort((a, b) => b.rank - a.rank)[0] : null;
      if (!pick || !tg) continue;
      const span = pick === s!.month ? 'month' : 'week';
      const sg = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
      out.push({
        a: lines[i].label, b: lines[j].label, corr: tg.corr, span, moveA: pick.a, moveB: pick.b, rank: pick.rank,
        text: `${lines[i].label} and ${lines[j].label.toLowerCase()} usually move ${closeness(tg.corr)} together (${tg.corr.toFixed(2)}) but split this ${span}: ${sg(pick.a)} against ${sg(pick.b)}.`,
      });
    }
  }
  return out.sort((x, y) => y.rank - x.rank);
}
