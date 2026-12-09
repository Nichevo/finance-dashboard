import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Holding } from '../model/invest';
import { notesFor, readCompanyNotes } from '../model/events';
import { figuresFor, readCompanyFigures } from '../model/companyFigures';
import { readTable, readTopCompanies } from '../model/portfolio';
import type { ResearchCompany } from '../model/watchlist';
import { researchCompanies } from '../model/watchlist';
import { CompanyDetail } from './CompanyDetail';
import type { CompanyPart } from './CompanyDetail';
import { limitDefaults } from '../model/holdings';
import { MovesTable, companyRows, heat } from './Markets';
import type { PriceHistory } from '../model/price';
import { marketMoves } from '../model/markets';
import { priceSymbol } from '../model/price';
import { ComingUp } from './ComingUp';
import { Fold, Help, useFolds } from './Fold';
import { TopScores, useScored } from './LookView';
import { useLookScores } from '../data/lookData';
import type { LookItem } from '../model/lookScore';

type Grid = string[][];
const GROUPS: [ResearchCompany['group'], string][] = [['top', 'Biggest exposures'], ['watch', 'Watching'], ['held', 'Held directly']];

/** The companies you research: top exposures, your watchlist and shares held on chosen platforms. */
export function Companies({ topcos, watchlist, notes, figures, holdings, cfg, fmt, lookItems = [] }: { topcos?: Grid; watchlist?: Grid; notes?: Grid; figures?: Grid; holdings: Holding[]; cfg: AppConfig; fmt: Fmt; lookItems?: LookItem[] }) {
  const list = useMemo(() => researchCompanies(readTopCompanies(readTable(topcos)), watchlist, holdings, cfg), [topcos, watchlist, holdings, cfg]);
  const allNotes = useMemo(() => readCompanyNotes(notes), [notes]);
  const allFigures = useMemo(() => readCompanyFigures(figures), [figures]);
  const [open, setOpen] = useState<string | null>(null);
  const [hs, setHs] = useState<Record<string, PriceHistory | null>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [part, setPart] = useState<CompanyPart>('overview');
  const picked = list.find((c) => c.name === open) ?? null;
  const folds = useFolds();
  const [lookOn, setLookOn] = useState(() => folds.isOpen('topscores'));
  const look = useLookScores(lookItems, lookOn);
  const scored = useScored(lookItems, look.records);
  const scoreOf = useMemo(() => {
    const by = Object.fromEntries(scored.map((x) => [x.symbol, x.score]));
    return Object.fromEntries(list.map((c) => [c.name, c.ticker ? by[priceSymbol(c.ticker, c.country)] ?? null : null]));
  }, [scored, list]);
  const bySymbol = useMemo(() => Object.fromEntries(list.filter((c) => c.ticker).map((c) => [priceSymbol(c.ticker, c.country), c])), [list]);
  if (!list.length) return null;
  const toTop = () => setTimeout(() => {
    const el = document.getElementById('companies-bar') ?? document.getElementById('company-detail');
    const bar = document.getElementById('companies-bar')?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - bar - 8) });
  }, 30);
  const pick = (c: ResearchCompany) => { setOpen(c.name); toTop(); };
  const close = () => {
    const was = open;
    setOpen(null);
    setTimeout(() => {
      const row = was ? document.querySelector<HTMLElement>(`#inv-companies [data-row="${CSS.escape(was)}"]`) : null;
      const bar = document.getElementById('companies-bar')?.getBoundingClientRect().height ?? 0;
      const el = row ?? document.getElementById('inv-companies');
      if (el) window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - bar - 60) });
    }, 30);
  };
  // Previous / next follow the table's current sort.
  const keys = order.length ? order : list.map((c) => c.name);
  const at = picked ? keys.indexOf(picked.name) : -1;
  const step = (d: number) => {
    const name = at >= 0 ? keys[at + d] : undefined;
    const c = name ? list.find((x) => x.name === name) : undefined;
    return c ? { name: c.name, go: () => pick(c) } : null;
  };
  const weekOf = (name: string) => { const h = hs[name]; return h ? marketMoves(h)?.week ?? null : null; };
  return (
    <>
    <section className="card" id="inv-companies" hidden={!!picked}>
      <h2>Companies</h2>
      <p className="muted small">Share price moves, P/E and dividend yield. Tap a company for what it does, its results, checks and notes.</p>
      <Help>Share prices now against last week, last month and a year ago (in each company's own currency, price only), with the P/E (price ÷ the last 12 months' earnings per share; hover for the forward P/E) and dividend yield. Sort by the biggest movers, then tap a company for what it does, its revenue and profit over the years with a forecast, margins and costs, staff numbers and revenue by market, simple health checks, key events on its share price and its annual reports. Each also gets notes from its annual reports (put "no" in the watchlist's Follow column to leave one out).</Help>
      {lookItems.length > 0 && (
        <div className="extras-grid look-strip">
          <Fold id="topscores" folds={folds} size="full" title="Highest look scores" summary={scored.length ? `${scored[0].name} ${scored[0].score}, ${scored.slice(1, 3).map((x) => `${x.name} ${x.score}`).join(', ')}` : 'A prompt to look closer: value, quality, trend and outlook in one number'} onOpen={() => setLookOn(true)}>
            {(o) => (o ? <TopScores items={lookItems} scored={scored} waiting={look.waiting} onOpen={(x) => { const c = bySymbol[x.symbol]; if (c) pick(c); }} canOpen={(x) => !!bySymbol[x.symbol]} /> : null)}
          </Fold>
        </div>
      )}
      <HeatMap list={list} hs={hs} onOpen={(name) => { const c = list.find((x) => x.name === name); if (c) pick(c); }} />
      <div data-jump="Share prices">
      <MovesTable
        extras
        onHistories={setHs}
        label="Companies"
        groups={GROUPS.map(([g, title]) => ({ title, rows: companyRows(list.filter((c) => c.group === g)) }))}
        onOpen={(name) => { const c = list.find((x) => x.name === name); if (c) pick(c); }}
        onOrder={setOrder}
        openKey={open}
        scores={lookItems.length ? scoreOf : undefined}
      />
      </div>
      <ComingUp list={list} notes={allNotes} onOpen={(name) => { const c = list.find((x) => x.name === name); if (c && open !== name) pick(c); }} />
      <Help label="Choosing these">
        You choose these in the sheet: the top {list.filter((c) => c.group === 'top').length} from the top-companies tab (setting <code>company_top_count</code>),
        a <code>watchlist</code> tab (Company, Ticker, Note, Follow), and shares on the platforms in <code>company_platforms</code>. Leave any out with <code>company_skip</code>.
      </Help>
    </section>
    {picked && (
      <div className="company-split">
        <nav className="company-list card" aria-label="Companies">
          {GROUPS.map(([g, title]) => {
            const rows = keys.map((k) => list.find((c) => c.name === k)).filter((c): c is ResearchCompany => !!c && c.group === g);
            return rows.length > 0 && (
              <div key={g}>
                <h4>{title}</h4>
                {rows.map((c) => {
                  const w = weekOf(c.name);
                  return (
                    <button key={c.name} className="company-row" aria-current={c.name === picked?.name} onClick={() => pick(c)}>
                      <span>{c.name}{c.ticker && <small className="muted">{priceSymbol(c.ticker, c.country)}</small>}</span>
                      <b className={w == null ? 'muted' : w > 0 ? 'good' : w < 0 ? 'bad' : ''}>{w == null ? '–' : `${w > 0 ? '+' : w < 0 ? '−' : ''}${Math.abs(w * 100).toFixed(1)}%`}</b>
                    </button>
                  );
                })}
              </div>
            );
          })}
          <p className="muted small">Week moves. Tap to switch company.</p>
        </nav>
        <CompanyDetail key={picked.name} company={picked} notes={notesFor(allNotes, picked.name, picked.ticker)} figures={figuresFor(allFigures, picked.name, picked.ticker)} holdings={holdings} limit={limitDefaults(cfg).limit_company} compareWith={list.filter((c) => c.ticker).map((c) => ({ name: c.name, symbol: priceSymbol(c.ticker, c.country) }))} fmt={fmt}
          onClose={close} part={part} onPart={setPart} prev={step(-1)} next={step(1)} />
      </div>
    )}
    </>
  );
}

type HeatPeriod = 'day' | 'week' | 'month' | 'year';
const HEAT_PERIODS: { id: HeatPeriod; label: string }[] = [{ id: 'day', label: 'Today' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }];
const FULL: Record<HeatPeriod, number> = { day: 0.03, week: 0.06, month: 0.1, year: 0.3 };

/** Every company as a tile: wider for a bigger exposure, coloured by its move. Tap a tile to open the company. */
function HeatMap({ list, hs, onOpen }: { list: ResearchCompany[]; hs: Record<string, PriceHistory | null>; onOpen: (name: string) => void }) {
  const [period, setPeriod] = useState<HeatPeriod>('week');
  const sized = list.filter((c) => c.total != null && Number.isFinite(c.total) && c.total > 0);
  const small = sized.length ? Math.min(...sized.map((c) => c.total!)) : 1;
  const tiles = list.map((c) => {
    const h = hs[c.name];
    const m = h ? marketMoves(h) : null;
    return { c, move: m ? m[period] : null, weight: c.total != null && c.total > 0 ? Math.sqrt(c.total / small) : 1, loaded: c.name in hs };
  });
  if (!tiles.some((t) => t.loaded)) return null;
  return (
    <div className="heatmap-wrap" data-jump="Heat map">
      <div className="segmented sort-switch" role="group" aria-label="Heat map period">
        {HEAT_PERIODS.map((p) => <button key={p.id} aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
      </div>
      <div className="heatmap">
        {tiles.map(({ c, move, weight }) => (
          <button key={c.name} className={`heat-tile${c.group === 'watch' ? ' watch' : ''}`} style={{ flex: `${weight} 1 ${Math.round(70 * Math.min(3, weight))}px`, background: heat(move, FULL[period]) }}
            onClick={() => onOpen(c.name)} title={c.name}>
            <b>{c.ticker || c.name}</b>
            <span>{move == null ? '–' : `${move > 0 ? '+' : move < 0 ? '−' : ''}${Math.abs(move * 100).toFixed(1)}%`}</span>
          </button>
        ))}
      </div>
      <p className="muted small">Wider tiles are bigger exposures; dashed ones you only watch. Green up, red down, in each company's own currency.</p>
    </div>
  );
}
