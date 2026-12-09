/**
 * Look score: one number from 0 to 100 that says whether a company might be worth a closer look,
 * built from four parts the app already works out, each scored 0 to 25. It is a prompt, not advice.
 *
 * - Value: today's P/E against the company's own P/E over the last ten years (low in its range scores well).
 * - Quality: the share of the health checks it passes (past performance, debt, dividends).
 * - Trend: price above its 200-day average, that average rising, and the last 12 months against its market.
 * - Outlook: room to the average analyst price target, and how often results beat the forecast.
 *
 * A missing part is left out and the rest are weighted up (the score is then "partial"); with fewer
 * than two parts there is no score. How much each part counts is an `AssumptionDef`, so the UI shows
 * sliders. Pure functions, so they run in tests.
 */
import type { Analysts } from './analysts';
import type { Check } from './company';
import type { PeBand } from './glance';
import type { PriceHistory } from './price';
import type { AssumptionDef, Assumptions } from './scenario';
import type { Sector } from './sectors';
import { canonicalSector } from './sectors';

export type LookKey = 'value' | 'quality' | 'trend' | 'outlook';
export const LOOK_KEYS: LookKey[] = ['value', 'quality', 'trend', 'outlook'];
export const LOOK_LABELS: Record<LookKey, string> = { value: 'Value', quality: 'Quality', trend: 'Trend', outlook: 'Outlook' };

export interface LookPart {
  /** 0 to 25. */
  score: number;
  /** One plain line on why. */
  why: string;
}
export type LookParts = Record<LookKey, LookPart | null>;

/** How much each part counts (0 leaves it out). */
export const LOOK_DEFS: AssumptionDef[] = LOOK_KEYS.map((key) => ({ key, label: `${LOOK_LABELS[key]} counts`, min: 0, max: 2, step: 0.25, default: 1, format: 'number' }));

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const part = (share: number, why: string): LookPart => ({ score: Math.round(clamp(share) * 250) / 10, why });
const pts = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}`;

/** Value: 25 when today's P/E is the lowest of the last ten years, 0 when it's the highest. */
export function valuePart(band: PeBand | null): LookPart | null {
  if (!band) return null;
  const where = band.now < band.low ? 'below its usual' : band.now > band.high ? 'above its usual' : band.now < band.median ? 'low in its usual' : 'high in its usual';
  return part(1 - band.rank, `P/E ${band.now.toFixed(1)}, ${where} ${band.low.toFixed(0)}–${band.high.toFixed(0)}`);
}

/** Quality: the share of the known health checks passed (needs at least three). */
export function qualityPart(checks: Check[]): LookPart | null {
  const known = checks.filter((c) => c.pass != null);
  if (known.length < 3) return null;
  const pass = known.filter((c) => c.pass).length;
  return part(pass / known.length, `Passes ${pass} of ${known.length} checks`);
}

const DAY = 864e5;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
/** Change over the year to the last close (null with under ~11 months of prices). */
export function yearChange(h: PriceHistory | null): number | null {
  if (!h || h.closes.length < 2) return null;
  const n = h.closes.length, end = t(h.dates[n - 1]), from = end - 365 * DAY;
  if (t(h.dates[0]) > from + 30 * DAY) return null;
  let i = 0;
  while (i < n - 1 && t(h.dates[i + 1]) <= from) i++;
  const a = h.closes[i];
  return a > 0 ? h.closes[n - 1] / a - 1 : null;
}
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/**
 * Trend: above its 200-day average (35%), that average higher than a month ago (15%), and the
 * last 12 months against `ref`, its market (50%: 20 points ahead or more scores full, 20 behind none).
 * Without `ref` the 12 months are judged on their own (+20% full, −20% none).
 */
export function trendPart(h: PriceHistory | null, ref: { label: string; h: PriceHistory | null } | null = null): LookPart | null {
  if (!h || h.closes.length < 221) return null;
  const c = h.closes, n = c.length, last = c[n - 1];
  const ma = mean(c.slice(n - 200)), maBefore = mean(c.slice(n - 221, n - 21));
  const above = last > ma, rising = ma > maBefore;
  const own = yearChange(h), other = ref ? yearChange(ref.h) : null;
  const rel = own != null && other != null ? own - other : null;
  const year = rel ?? own;
  const yScore = year == null ? 0.5 : clamp(0.5 + year / 0.4);
  const bits = [above ? 'Above its 200-day average' : 'Below its 200-day average'];
  if (rel != null && ref) bits.push(`${pts(rel)} points vs ${ref.label} over 12 months`);
  else if (own != null) bits.push(`${pts(own)}% over 12 months`);
  return part(0.35 * (above ? 1 : 0) + 0.15 * (rising ? 1 : 0) + 0.5 * yScore, bits.join('; '));
}

/**
 * Outlook: room to the average analyst target (70%: 25% above the price scores full, 25% below none)
 * and how many of the last four results beat the forecast (30%). Targets more than 150% away from the
 * price are taken as a currency mix-up and ignored.
 */
export function outlookPart(a: Analysts | null, last: number | null): LookPart | null {
  if (!a) return null;
  const up = a.mean != null && last != null && last > 0 ? a.mean / last - 1 : null;
  const room = up != null && Math.abs(up) <= 1.5 ? up : null;
  const beats = a.beats.slice(-4);
  const beat = beats.length ? beats.filter((b) => b.surprise > 0).length / beats.length : null;
  if (room == null && beat == null) return null;
  const s1 = room == null ? null : clamp(0.5 + room / 0.5);
  const share = s1 != null && beat != null ? 0.7 * s1 + 0.3 * beat : (s1 ?? beat)!;
  const bits: string[] = [];
  if (room != null) bits.push(`Average target ${Math.abs(room * 100).toFixed(0)}% ${room >= 0 ? 'above' : 'below'} the price${a.count ? ` (${a.count} analysts)` : ''}`);
  if (beat != null) bits.push(`beat the forecast ${beats.filter((b) => b.surprise > 0).length} of ${beats.length} times`);
  const why = bits.join('; ');
  return part(share, why.charAt(0).toUpperCase() + why.slice(1));
}

export interface LookTotal {
  /** 0 to 100, or null with fewer than two parts. */
  score: number | null;
  partial: boolean;
}

/** The parts weighted into one number from 0 to 100. */
export function lookTotal(parts: LookParts, weights: Assumptions = {}): LookTotal {
  let sum = 0, w = 0, have = 0;
  for (const k of LOOK_KEYS) {
    const p = parts[k];
    if (!p) continue;
    have++;
    const wk = weights[k] ?? 1;
    sum += (p.score / 25) * wk; w += wk;
  }
  return { score: have >= 2 && w > 0 ? Math.round((sum / w) * 100) : null, partial: have < LOOK_KEYS.length };
}

export interface LookInput {
  band: PeBand | null;
  checks: Check[];
  h: PriceHistory | null;
  ref?: { label: string; h: PriceHistory | null } | null;
  analysts: Analysts | null;
}
export function lookParts(x: LookInput): LookParts {
  const last = x.h?.closes.length ? x.h.closes[x.h.closes.length - 1] : null;
  return { value: valuePart(x.band), quality: qualityPart(x.checks), trend: trendPart(x.h, x.ref ?? null), outlook: outlookPart(x.analysts, last) };
}

/** A company with its parts, as kept per device. */
export interface LookRecord {
  symbol: string;
  name: string;
  sector: string;
  parts: LookParts;
  /** 1-month and 1-year price changes, for the cards. */
  month: number | null;
  year: number | null;
  asOf: string;
}

export interface Scored extends LookRecord { score: number; partial: boolean }

/** Records with a score, highest first. */
export function ranked(records: LookRecord[], weights: Assumptions = {}): Scored[] {
  return records.flatMap((r) => { const t = lookTotal(r.parts, weights); return t.score == null ? [] : [{ ...r, score: t.score, partial: t.partial }]; })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export interface SectorLook { sector: Sector; count: number; average: number; best: Scored }

/** Per sector: how many companies are scored, their average score and the highest. Sectors with none are left out. */
export function sectorLooks(scored: Scored[]): SectorLook[] {
  const by = new Map<Sector, Scored[]>();
  for (const s of scored) {
    const k = canonicalSector(s.sector);
    if (k) by.set(k, [...(by.get(k) ?? []), s]);
  }
  return [...by.entries()].map(([sector, xs]) => {
    const best = xs.reduce((a, b) => (b.score > a.score ? b : a));
    return { sector, count: xs.length, average: Math.round(mean(xs.map((x) => x.score))), best };
  }).sort((a, b) => b.average - a.average || b.count - a.count);
}

/** Change over about a month to the last close. */
export function monthChange(h: PriceHistory | null): number | null {
  if (!h || h.closes.length < 2) return null;
  const n = h.closes.length, from = t(h.dates[n - 1]) - 30 * DAY;
  if (t(h.dates[0]) > from) return null;
  let i = 0;
  while (i < n - 1 && t(h.dates[i + 1]) <= from) i++;
  return h.closes[i] > 0 ? h.closes[n - 1] / h.closes[i] - 1 : null;
}

/** Direction from the trend part: rising, falling or flat. */
export function direction(p: LookPart | null): 'rising' | 'falling' | 'flat' | null {
  if (!p) return null;
  return p.score >= 15 ? 'rising' : p.score <= 8 ? 'falling' : 'flat';
}

/** One line for the closed card: the two highest sector averages and the top company. */
export function lookSummary(sectors: SectorLook[], scored: Scored[]): string {
  if (!sectors.length) return '';
  const top = sectors.slice(0, 2).map((s) => `${s.sector} ${s.average}`).join(', ');
  return `Highest averages: ${top}. Top company: ${scored[0].name} ${scored[0].score}.`;
}

// ── Which companies get scored ────────────────────────────────────────────────

export interface LookItem {
  symbol: string;
  name: string;
  sector: string;
  /** Why it's in the list: one of yours (top, watch, held) and/or an index it belongs to. */
  tags: string[];
}

/**
 * The companies to score: the ones you follow first (with their group as a tag), then index members
 * (NZX 50, S&P 500 largest) tagged with the index. Each symbol once; a followed company without a
 * sector takes its index sector.
 */
export function lookUniverse(followed: { name: string; symbol: string; sector?: string; tag: string }[], indexes: { tag: string; members: { name: string; ticker: string; sector: string }[] }[]): LookItem[] {
  const out = new Map<string, LookItem>();
  for (const f of followed) {
    const s = f.symbol.toUpperCase();
    if (!s) continue;
    const had = out.get(s);
    if (had) { if (!had.tags.includes(f.tag)) had.tags.push(f.tag); continue; }
    out.set(s, { symbol: s, name: f.name, sector: f.sector ?? '', tags: [f.tag] });
  }
  for (const ix of indexes) for (const m of ix.members) {
    const s = m.ticker.toUpperCase();
    const had = out.get(s);
    if (had) { if (!had.sector) had.sector = m.sector; if (!had.tags.includes(ix.tag)) had.tags.push(ix.tag); continue; }
    out.set(s, { symbol: s, name: m.name, sector: m.sector, tags: [ix.tag] });
  }
  return [...out.values()];
}

/** What a company's 12 months are compared with: its home index, or for US shares its sector fund. */
export function lookRef(symbol: string, sector: string, funds: Partial<Record<Sector, string>>): { label: string; symbol: string } {
  if (/\.NZ$/i.test(symbol)) return { label: 'NZX 50', symbol: '^NZ50' };
  if (/\.AX$/i.test(symbol)) return { label: 'ASX 200', symbol: '^AXJO' };
  const s = canonicalSector(sector);
  const fund = s ? funds[s] : undefined;
  return fund && s ? { label: `US ${s.toLowerCase()}`, symbol: fund } : { label: 'S&P 500', symbol: '^GSPC' };
}

/** Whether a saved record is recent enough to show without working it out again (3 days). */
export function fresh(r: LookRecord | undefined, today: string): boolean {
  return !!r && (t(today) - t(r.asOf)) / DAY < 3;
}
