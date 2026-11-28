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
import { limitDefaults } from '../model/holdings';
import { MovesTable, companyRows } from './Markets';
import { ComingUp } from './ComingUp';

type Grid = string[][];
const GROUPS: [ResearchCompany['group'], string][] = [['top', 'Biggest exposures'], ['watch', 'Watching'], ['held', 'Held directly']];

/** The companies you research: top exposures, your watchlist and shares held on chosen platforms. */
export function Companies({ topcos, watchlist, notes, figures, holdings, cfg, fmt }: { topcos?: Grid; watchlist?: Grid; notes?: Grid; figures?: Grid; holdings: Holding[]; cfg: AppConfig; fmt: Fmt }) {
  const list = useMemo(() => researchCompanies(readTopCompanies(readTable(topcos)), watchlist, holdings, cfg), [topcos, watchlist, holdings, cfg]);
  const allNotes = useMemo(() => readCompanyNotes(notes), [notes]);
  const allFigures = useMemo(() => readCompanyFigures(figures), [figures]);
  const [open, setOpen] = useState<string | null>(null);
  const picked = list.find((c) => c.name === open) ?? null;
  if (!list.length) return null;
  const pick = (c: ResearchCompany) => {
    setOpen(open === c.name ? null : c.name);
    if (open !== c.name) setTimeout(() => document.getElementById('company-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  return (
    <section className="card" id="inv-companies">
      <h2>Companies</h2>
      <p className="muted small">Share prices now against last week, last month and a year ago (in each company's own currency, price only), with the P/E (price ÷ the last 12 months' earnings per share; hover for the forward P/E) and dividend yield. Sort by the biggest movers, then tap a company for what it does, its revenue and profit over the years with a forecast, margins and costs, staff numbers and revenue by market, simple health checks, key events on its share price and its annual reports. Each also gets notes from its annual reports (put "no" in the watchlist's Follow column to leave one out).</p>
      <MovesTable
        extras
        label="Companies"
        groups={GROUPS.map(([g, title]) => ({ title, rows: companyRows(list.filter((c) => c.group === g)) }))}
        onOpen={(name) => { const c = list.find((x) => x.name === name); if (c) pick(c); }}
        openKey={open}
      />
      <ComingUp list={list} notes={allNotes} onOpen={(name) => { const c = list.find((x) => x.name === name); if (c && open !== name) pick(c); }} />
      {picked && <CompanyDetail key={picked.name} company={picked} notes={notesFor(allNotes, picked.name, picked.ticker)} figures={figuresFor(allFigures, picked.name, picked.ticker)} holdings={holdings} limit={limitDefaults(cfg).limit_company} fmt={fmt} onClose={() => setOpen(null)} />}
      <p className="muted small">
        You choose these in the sheet: the top {list.filter((c) => c.group === 'top').length} from the top-companies tab (setting <code>company_top_count</code>),
        a <code>watchlist</code> tab (Company, Ticker, Note, Follow), and shares on the platforms in <code>company_platforms</code>. Leave any out with <code>company_skip</code>.
      </p>
    </section>
  );
}
