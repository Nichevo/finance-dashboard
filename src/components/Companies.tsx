import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Holding } from '../model/invest';
import { notesFor, readCompanyNotes } from '../model/events';
import { readTable, readTopCompanies } from '../model/portfolio';
import type { ResearchCompany } from '../model/watchlist';
import { researchCompanies } from '../model/watchlist';
import { CompanyDetail } from './CompanyDetail';

type Grid = string[][];
const GROUPS: [ResearchCompany['group'], string][] = [['top', 'Biggest exposures'], ['watch', 'Watching'], ['held', 'Held directly']];

/** The companies you research: top exposures, your watchlist and shares held on chosen platforms. */
export function Companies({ topcos, watchlist, notes, holdings, cfg, fmt }: { topcos?: Grid; watchlist?: Grid; notes?: Grid; holdings: Holding[]; cfg: AppConfig; fmt: Fmt }) {
  const list = useMemo(() => researchCompanies(readTopCompanies(readTable(topcos)), watchlist, holdings, cfg), [topcos, watchlist, holdings, cfg]);
  const allNotes = useMemo(() => readCompanyNotes(notes), [notes]);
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
      <p className="muted small">Tap one for what it does, its revenue and profit over the years with a forecast, simple health checks, key events on its share price and its annual reports. ★ marks companies you follow closely, which also get notes from their annual reports.</p>
      {GROUPS.map(([g, label]) => {
        const cs = list.filter((c) => c.group === g);
        if (!cs.length) return null;
        return (
          <div key={g}>
            <h3 className="small">{label}</h3>
            <div className="chips">
              {cs.map((c) => (
                <button key={c.name} className={`chip${open === c.name ? ' on' : ''}`} aria-expanded={open === c.name} onClick={() => pick(c)}>
                  {(c.follow || notesFor(allNotes, c.name, c.ticker).length > 0) && <span className="follow-star" aria-label="followed closely">★</span>}
                  {c.name}{c.ticker ? <small> {c.ticker}</small> : null}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {picked && <CompanyDetail key={picked.name} company={picked} notes={notesFor(allNotes, picked.name, picked.ticker)} fmt={fmt} onClose={() => setOpen(null)} />}
      <p className="muted small">
        You choose these in the sheet: the top {list.filter((c) => c.group === 'top').length} from the top-companies tab (setting <code>company_top_count</code>),
        a <code>watchlist</code> tab (Company, Ticker, Note, Follow), and shares on the platforms in <code>company_platforms</code>. Leave any out with <code>company_skip</code>.
      </p>
    </section>
  );
}
