import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Holding } from '../model/invest';
import type { LookItem, LookParts, LookRecord, Scored } from '../model/lookScore';
import { LOOK_DEFS, LOOK_KEYS, LOOK_LABELS, direction, lookTotal, ranked, sectorLooks, yearChange } from '../model/lookScore';
import type { Leader, Sector } from '../model/sectors';
import { canonicalSector, weightsFor, yourSectors } from '../model/sectors';
import { proxySymbol } from '../model/marketView';
import type { PriceHistory } from '../model/price';
import { useLookWeights } from '../lookStore';
import { AssumptionControls } from './AssumptionControls';
import { Help } from './Fold';
import { useHistories } from './SectorView';

const pc = (x: number | null | undefined) => (x == null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`);
const cls = (x: number | null | undefined) => (x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : '');
/** Colour for a score: red under 40 through amber to green from 70. */
export const scoreColour = (s: number) => (s >= 70 ? 'var(--good)' : s >= 60 ? 'color-mix(in srgb, var(--good) 70%, var(--warn))' : s >= 50 ? 'var(--warn)' : s >= 40 ? 'color-mix(in srgb, var(--warn) 50%, var(--bad))' : 'var(--bad)');

/** A score in a ring that fills to it. */
export function Ring({ score, size = 'md', partial }: { score: number; size?: 'sm' | 'md' | 'lg'; partial?: boolean }) {
  return (
    <span className={`look-ring ${size}`} style={{ ['--v' as string]: score, ['--c' as string]: scoreColour(score) }} title={partial ? 'Look score (partial: some parts missing)' : 'Look score'} role="img" aria-label={`Look score ${score}${partial ? ', partial' : ''}`}>
      <span>{score}</span>
    </span>
  );
}

/** Four small bars: value, quality, trend, outlook. */
export function PartBars({ parts }: { parts: LookParts }) {
  return (
    <span className="look-parts" title={LOOK_KEYS.map((k) => `${LOOK_LABELS[k]} ${parts[k] ? `${Math.round(parts[k]!.score)}/25` : 'missing'}`).join(', ')}>
      {LOOK_KEYS.map((k) => <i key={k}><b style={{ width: `${parts[k] ? (parts[k]!.score / 25) * 100 : 0}%` }} /></i>)}
    </span>
  );
}

/** Sliders for how much each part counts. */
export function LookWeights() {
  const [w, set, reset] = useLookWeights();
  return (
    <details className="look-weights">
      <summary className="small">Weights: {LOOK_KEYS.map((k) => `${LOOK_LABELS[k]} ${w[k]}`).join(' · ')}</summary>
      <AssumptionControls defs={LOOK_DEFS} values={w} onChange={set} />
      <button type="button" className="linkish small" onClick={reset}>Back to equal weights</button>
    </details>
  );
}

const HOW = (
  <Help label="How the look score works">
    A prompt to look closer, not advice. Four parts, each 0 to 25: <b>value</b> (today's P/E against the company's own P/E over ten years: low in its range scores well),
    <b> quality</b> (the share of the health checks it passes), <b>trend</b> (price above its 200-day average, that average rising, and 12 months against its market)
    and <b>outlook</b> (room to the average analyst target, and how often results beat the forecast). A part without figures is left out and the score is marked partial.
    The weights change how much each part counts. Scores are kept in this browser and worked out again after three days, or when you open the company.
  </Help>
);

/** The score on a company page, with each part and why. */
export function LookCard({ rec, rank, of }: { rec: LookRecord | null; rank?: number; of?: number }) {
  const [w] = useLookWeights();
  if (!rec) return null;
  const t = lookTotal(rec.parts, w);
  if (t.score == null) return null;
  const weak = LOOK_KEYS.filter((k) => rec.parts[k]).sort((a, b) => rec.parts[a]!.score - rec.parts[b]!.score);
  const strong = weak.slice().reverse();
  const line = `Strongest on ${LOOK_LABELS[strong[0]].toLowerCase()}, weakest on ${LOOK_LABELS[weak[0]].toLowerCase()}.`;
  return (
    <div className="look-card">
      <h3>Look score</h3>
      <div className="look-head">
        <Ring score={t.score} size="lg" partial={t.partial} />
        <p className="small">{line}{rank && of ? <span className="muted"> {ordinal(rank)} of {of} scored.</span> : null}{t.partial ? <span className="muted"> Partial: some figures are missing.</span> : null}</p>
      </div>
      {LOOK_KEYS.map((k) => {
        const p = rec.parts[k];
        return (
          <div key={k} className="look-row">
            <span>{LOOK_LABELS[k]}</span>
            <span><i><b style={{ width: `${p ? (p.score / 25) * 100 : 0}%` }} /></i><small className="muted">{p ? p.why : 'No figures for this part'}</small></span>
            <span className="num">{p ? `${Math.round(p.score)}/25` : '–'}</span>
          </div>
        );
      })}
      <LookWeights />
      {HOW}
    </div>
  );
}
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** Scores for the given items, with the current weights. */
export function useScored(items: LookItem[], records: Record<string, LookRecord>): Scored[] {
  const [w] = useLookWeights();
  return useMemo(() => ranked(items.map((i) => records[i.symbol]).filter((r): r is LookRecord => !!r).map((r) => ({ ...r, name: items.find((i) => i.symbol === r.symbol)?.name ?? r.name })), w), [items, records, w]);
}

/** A one-year line for a card. */
function Spark({ h }: { h: PriceHistory | null | undefined }) {
  if (!h || h.closes.length < 2) return <span className="look-spark" />;
  const c = h.closes, lo = Math.min(...c), hi = Math.max(...c), n = c.length;
  const y = (v: number) => 30 - ((v - lo) / (hi - lo || 1)) * 26;
  const up = c[n - 1] >= c[0];
  return (
    <svg className="look-spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={`var(--${up ? 'good' : 'bad'})`} strokeWidth="1.6" vectorEffect="non-scaling-stroke" points={c.map((v, i) => `${((i / (n - 1)) * 100).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />
    </svg>
  );
}

const DIR = { rising: ['↗ Rising', 'good'], falling: ['↘ Falling', 'bad'], flat: ['→ Flat', 'muted'] } as const;

/** A company as a card: score, one-year line, month and year, direction, tags and the part bars. */
function ScoreCard({ s, item, h, onOpen }: { s: Scored; item?: LookItem; h?: PriceHistory | null; onOpen?: () => void }) {
  const d = direction(s.parts.trend);
  const body = (
    <>
      <span className="look-card-head"><span className="look-name">{s.name}<small className="muted">{s.sector || s.symbol}</small></span><Ring score={s.score} partial={s.partial} /></span>
      <Spark h={h} />
      <span className="look-kv"><span>1 month</span><span className={cls(s.month)}>{pc(s.month)}</span><span>1 year</span><span className={cls(s.year)}>{pc(s.year)}</span></span>
      <span className="look-tags">
        {d && <span className={`look-tag ${DIR[d][1]}`}>{DIR[d][0]}</span>}
        {(item?.tags ?? []).map((t) => <span key={t} className={`look-tag${/NZX|S&P/.test(t) ? '' : ' yours'}`}>{t}</span>)}
        {s.partial && <span className="look-tag">partial</span>}
      </span>
      <PartBars parts={s.parts} />
    </>
  );
  return onOpen ? <button type="button" className="look-sc" onClick={onOpen}>{body}</button> : <div className="look-sc">{body}</div>;
}

/** The highest-scoring companies as cards, with filters. */
export function TopScores({ items, scored, waiting, onOpen, canOpen }: { items: LookItem[]; scored: Scored[]; waiting: number; onOpen?: (s: Scored) => void; canOpen?: (s: Scored) => boolean }) {
  const tags = useMemo(() => [...new Set(items.flatMap((i) => i.tags))], [items]);
  const [tag, setTag] = useState('');
  const byKey = useMemo(() => Object.fromEntries(items.map((i) => [i.symbol, i])), [items]);
  const shown = scored.filter((s) => !tag || byKey[s.symbol]?.tags.includes(tag)).slice(0, 8);
  const hs = useHistories(shown.map((s) => s.symbol), shown.length > 0);
  return (
    <>
      <div className="segmented sort-switch look-filter" role="group" aria-label="Show">
        <button aria-pressed={!tag} onClick={() => setTag('')}>All scored</button>
        {tags.map((t) => <button key={t} aria-pressed={tag === t} onClick={() => setTag(t)}>{t}</button>)}
      </div>
      {shown.length ? (
        <div className="look-cards">{shown.map((s) => <ScoreCard key={s.symbol} s={s} item={byKey[s.symbol]} h={hs?.[s.symbol]} onOpen={onOpen && (!canOpen || canOpen(s)) ? () => onOpen(s) : undefined} />)}</div>
      ) : <p className="muted small">{waiting ? 'Working out scores…' : 'No scores yet for these.'}</p>}
      <p className="muted small">{waiting ? `Working out ${waiting} more. ` : ''}Bars under each card: value, quality, trend, outlook.{onOpen ? ' Tap a company you follow for its page.' : ''}</p>
      <LookWeights />
      {HOW}
    </>
  );
}

const TREND: Record<string, [string, string]> = { 'turning up': ['Turning up', 'up'], leading: ['Leading', 'lead'], fading: ['Fading', 'fade'], lagging: ['Lagging', 'lag'] };
type Sort = 'score' | 'year' | 'turning';

/** Sectors by the average look score of their scored companies, with returns, trend, your share and the top company. */
export function WhereToLook({ items, scored, waiting, hs, leaderRows, holdings, cfg, onPick }: {
  items: LookItem[]; scored: Scored[]; waiting: number; hs: Record<string, PriceHistory | null> | null; leaderRows: Leader[];
  holdings: Holding[]; cfg: AppConfig; onPick: (s: Sector) => void;
}) {
  const [sort, setSort] = useState<Sort>('score');
  const looks = useMemo(() => sectorLooks(scored), [scored]);
  const nz = useMemo(() => new Set(items.filter((i) => /\.NZ$/i.test(i.symbol)).map((i) => i.symbol)), [items]);
  const yours = useMemo(() => (holdings.length ? yourSectors(holdings, (h) => proxySymbol({ ...h, region: '' }), cfg.settings) : null), [holdings, cfg.settings]);
  const world = weightsFor('URTH', cfg.settings);
  const wt = Object.values(world).reduce((t, x) => t + (x ?? 0), 0) || 1;
  const rows = looks.map((l) => {
    const lead = leaderRows.find((r) => r.label === l.sector);
    const fund = lead ? hs?.[lead.symbol] ?? null : null;
    const nzYears = scored.filter((s) => nz.has(s.symbol) && s.year != null && canonicalSector(s.sector) === l.sector).map((s) => s.year!);
    return { ...l, us: yearChange(fund), nz: nzYears.length ? nzYears.reduce((a, b) => a + b, 0) / nzYears.length : null, trend: lead?.trend ?? '', m3: lead?.m3 ?? null,
      you: yours && yours.placed > 0 ? yours.share[l.sector] ?? 0 : null, world: (world[l.sector] ?? 0) / wt };
  });
  const order = [...rows].sort((a, b) => sort === 'score' ? b.average - a.average : sort === 'year' ? (b.us ?? -9) - (a.us ?? -9) : (b.trend === 'turning up' ? 1 : 0) - (a.trend === 'turning up' ? 1 : 0) || (b.m3 ?? -9) - (a.m3 ?? -9));
  if (!rows.length) return <p className="muted small">{waiting ? `Working out scores for ${waiting} companies… this takes a minute the first time.` : 'No scores yet.'}</p>;
  return (
    <>
      <div className="segmented sort-switch" role="group" aria-label="Sort sectors">
        <span className="muted small">Sort:</span>
        <button aria-pressed={sort === 'score'} onClick={() => setSort('score')}>Look score</button>
        <button aria-pressed={sort === 'year'} onClick={() => setSort('year')}>1 year</button>
        <button aria-pressed={sort === 'turning'} onClick={() => setSort('turning')}>Turning up</button>
      </div>
      <div className="look-sectors">
        {order.map((r) => {
          const tr = TREND[r.trend];
          const mx = Math.max(r.you ?? 0, r.world, 0.01) * 1.25;
          return (
            <button key={r.sector} type="button" className="look-sector" onClick={() => onPick(r.sector)}>
              <span className="look-card-head"><span className="look-name">{r.sector}<small className="muted">{r.count} scored</small></span><Ring score={r.average} /></span>
              <span className="look-three">
                <span>US 1Y<b className={cls(r.us)}>{pc(r.us)}</b></span>
                <span>NZ 1Y<b className={cls(r.nz)}>{pc(r.nz)}</b></span>
                <span>{tr ? <em className={`look-trend ${tr[1]}`}>{tr[0]}</em> : null}</span>
              </span>
              {r.you != null && (
                <span className="look-weight small muted">You {(r.you * 100).toFixed(0)}% · World {(r.world * 100).toFixed(0)}%
                  <span className="weight-track" aria-hidden="true"><i style={{ width: `${(r.you / mx) * 100}%` }} /><b style={{ width: `${(r.world / mx) * 100}%` }} /></span>
                </span>
              )}
              <span className="look-top"><span><small className="muted">Top score</small>{r.best.name}</span><Ring score={r.best.score} size="sm" /></span>
            </button>
          );
        })}
      </div>
      <p className="muted small">{waiting ? `Working out ${waiting} more companies. ` : ''}Average look score of the NZX 50 members, the largest S&amp;P 500 companies and the companies you follow in each sector. US 1Y is the sector fund; NZ 1Y the average of its scored NZX 50 members. Tap a sector for its panel.</p>
      <LookWeights />
      {HOW}
    </>
  );
}

/** "Scores in this sector" for the sector panel. */
export function SectorScores({ scored, onOpen }: { scored: Scored[]; onOpen?: (s: Scored) => void }) {
  if (!scored.length) return null;
  const avg = Math.round(scored.reduce((t, s) => t + s.score, 0) / scored.length);
  return (
    <div className="look-in-sector">
      <h4>Scores in this sector</h4>
      <p className="muted small">Average {avg} from {scored.length} scored{scored.length > 6 ? '; top 6 shown' : ''}.</p>
      {scored.slice(0, 6).map((s) => {
        const row = (
          <>
            <Ring score={s.score} size="sm" partial={s.partial} />
            <span>{s.name}<small className="muted">{s.parts.value?.why ?? s.symbol}</small></span>
            <span className={`num ${cls(s.year)}`}>{pc(s.year)}<small className="muted">1 year</small></span>
          </>
        );
        return onOpen ? <button key={s.symbol} type="button" className="look-line" onClick={() => onOpen(s)}>{row}</button> : <div key={s.symbol} className="look-line">{row}</div>;
      })}
    </div>
  );
}
