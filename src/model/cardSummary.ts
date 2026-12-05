/**
 * One-line summaries shown on closed cards in Market update → More on the markets, so the
 * page reads without opening anything. Pure functions of figures the cards already load.
 * Each returns '' when there's nothing to say yet; the card then shows its plain description.
 */

/** Signed percent with one decimal and a real minus sign: 0.012 → "+1.2%". */
export const pct = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;

const signedMoney = (x: number, money: (n: number) => string) => `${x >= 0 ? '+' : '−'}${money(Math.abs(x))}`;

/** "About +$1,240: shares +$1,610, NZD −$370". */
export function splitSummary(s: { shares: number; currency: number; covered: number }, money: (n: number) => string): string {
  if (!(s.covered > 0)) return '';
  return `About ${signedMoney(s.shares + s.currency, money)}: shares ${signedMoney(s.shares, money)}, NZD ${signedMoney(s.currency, money)}`;
}

/** "NZD moves added about $370 this week" / "took about $370 off". */
export function currencySummary(e: { total: number; rows: unknown[] }, money: (n: number) => string): string {
  if (!e.rows.length) return '';
  return e.total <= 0 ? `NZD moves took about ${money(Math.abs(e.total))} off this week` : `NZD moves added about ${money(e.total)} this week`;
}

/** The next two dates: "10 Dec US inflation · 16 Dec NZ GDP". */
export function datesSummary(dates: { date: string; title: string }[], today: string, short: (d: string) => string): string {
  return dates.filter((d) => d.date >= today).slice(0, 2).map((d) => `${short(d.date)} ${d.title}`).join(' · ');
}

/** Biggest riser and faller: "Meridian Energy +3.1%, Chorus −2.0%". */
export function moversSummary(up: { name: string; move: number | null }[], down: { name: string; move: number | null }[]): string {
  const parts = [up[0], down[0]].filter((m) => m && m.move != null).map((m) => `${m.name} ${pct(m.move!)}`);
  return parts.join(', ');
}

/** Best and worst line: "Technology +2.4%, Energy −1.8%". */
export function rangeSummary(rows: { label: string; move: number | null }[]): string {
  const ok = rows.filter((r): r is { label: string; move: number } => r.move != null && Number.isFinite(r.move));
  if (ok.length < 2) return '';
  const sorted = [...ok].sort((a, b) => b.move - a.move);
  const best = sorted[0], worst = sorted[sorted.length - 1];
  return `${best.label} ${pct(best.move)}, ${worst.label} ${pct(worst.move)}`;
}

/** Sector leaders: "Technology leads, Energy lags (3 months vs the S&P 500)". */
export function leadersSummary(rows: { label: string; m3: number | null }[]): string {
  const ok = rows.filter((r): r is { label: string; m3: number } => r.m3 != null && Number.isFinite(r.m3));
  if (ok.length < 2) return '';
  const sorted = [...ok].sort((a, b) => b.m3 - a.m3);
  return `${sorted[0].label} leads, ${sorted[sorted.length - 1].label} lags over 3 months`;
}

/** Your biggest gap to the market: "Technology 31% vs 24% in MSCI World". */
export function weightsSummary(you: Record<string, number | undefined>, market: Record<string, number | undefined>, marketName: string): string {
  const total = Object.values(market).reduce<number>((t, x) => t + (x ?? 0), 0) || 1;
  let best: { s: string; y: number; m: number } | null = null;
  for (const s of new Set([...Object.keys(you), ...Object.keys(market)])) {
    const y = you[s] ?? 0, m = (market[s] ?? 0) / total;
    if (!best || Math.abs(y - m) > Math.abs(best.y - best.m)) best = { s, y, m };
  }
  if (!best || Math.abs(best.y - best.m) < 0.005) return '';
  return `${best.s} ${Math.round(best.y * 100)}% vs ${Math.round(best.m * 100)}% in ${marketName}`;
}

/** "OCR 2.25%, US 10-year 4.21%, VIX 15 normal". */
export function ratesSummary(i: { ocr: number | null; us10: number | null; vix: number | null; vixLow: number | null; vixHigh: number | null }): string {
  const mood = i.vix == null ? '' : i.vixLow != null && i.vix < i.vixLow ? 'calm' : i.vixHigh != null && i.vix > i.vixHigh ? 'nervous' : 'normal';
  return [
    i.ocr != null ? `OCR ${i.ocr.toFixed(2)}%` : '',
    i.us10 != null ? `US 10-year ${i.us10.toFixed(2)}%` : '',
    i.vix != null ? `VIX ${i.vix.toFixed(0)} ${mood}` : '',
  ].filter(Boolean).join(', ');
}

/** "Dairy +1.4% at the last auction". */
export function dairySummary(gdt: { change: number }[]): string {
  if (!gdt.length) return '';
  return `Dairy ${gdt[0].change > 0 ? '+' : gdt[0].change < 0 ? '−' : ''}${Math.abs(gdt[0].change).toFixed(1)}% at the last auction`;
}

/** "Inflation 2.7%, unemployment 5.1%" from labelled figures (missing ones are skipped). */
export function figuresSummary(figs: { label: string; text: string | null }[]): string {
  return figs.filter((f) => f.text).map((f, i) => `${i && /^[A-Z][a-z]/.test(f.label) ? f.label.charAt(0).toLowerCase() + f.label.slice(1) : f.label} ${f.text}`).join(', ');
}
