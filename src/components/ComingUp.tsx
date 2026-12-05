import { useEffect, useState } from 'react';
import { priceHistory, secProfile } from '../data/companyData';
import type { CompanyNote } from '../model/events';
import { notesFor } from '../model/events';
import { priceSymbol } from '../model/price';
import type { Upcoming } from '../model/upcoming';
import { comingUp, nextAnnual, nextDividends, nextResults, upcomingNotes } from '../model/upcoming';
import type { ResearchCompany } from '../model/watchlist';
import { nice } from './investUi';
import { Help } from './Fold';

const today = () => new Date().toISOString().slice(0, 10);

/** Everything coming up for one company: estimates from its SEC filings and dividends, plus dated sheet rows. */
async function forCompany(c: ResearchCompany, notes: CompanyNote[]): Promise<Upcoming[]> {
  const now = today();
  const symbol = c.ticker ? priceSymbol(c.ticker, c.country) : '';
  const items: Upcoming[] = upcomingNotes(notesFor(notes, c.name, c.ticker), now);
  const [h, p] = await Promise.all([
    symbol ? priceHistory(symbol, '1y').catch(() => null) : Promise.resolve(null),
    symbol && !/\.(NZ|AX)$/i.test(symbol) ? secProfile(c.name, c.ticker).catch(() => null) : Promise.resolve(null),
  ]);
  if (h) items.push(...nextDividends(h.dividends, now, h.currency));
  if (p) {
    const res = nextResults(p.announcements.filter((a) => a.items?.includes('2.02')).map((a) => a.filed), now);
    if (res) items.push(res);
    const ann = nextAnnual(p.annual.map((f) => f.filed), now);
    if (ann) items.push(ann);
  }
  return comingUp(items, now, 90);
}

/** Companies card: results and dividend dates in the next three months, soonest first. Tap one for the company. */
export function ComingUp({ list, notes, onOpen }: { list: ResearchCompany[]; notes: CompanyNote[]; onOpen: (name: string) => void }) {
  const [rows, setRows] = useState<{ name: string; u: Upcoming }[] | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    Promise.all(list.map((c) => forCompany(c, notes).then((us) => us.map((u) => ({ name: c.name, u }))).catch(() => [])))
      .then((all) => live && setRows(all.flat().sort((a, b) => a.u.date.localeCompare(b.u.date))));
    return () => { live = false; };
  }, [list, notes]);
  return (
    <div id="inv-coming" data-jump="Coming up">
      <h3>Coming up in the next 3 months</h3>
      {rows == null ? <p className="muted small">Looking for results and dividend dates…</p>
        : !rows.length ? <p className="muted small">No results or dividend dates found for the next 3 months.</p>
          : (
            <div className="hscroll">
              <table className="moves coming">
                <tbody>
                  {rows.map(({ name, u }, i) => (
                    <tr key={`${name}-${u.date}-${i}`} className="click" tabIndex={0} onClick={() => onOpen(name)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(name); } }}>
                      <td className="nowrap">{nice(u.date)}</td>
                      <th scope="row">{name}</th>
                      <td>
                        {u.title}{u.estimate && <span className="tag" title="Worked out from last year, not announced">expected</span>}
                        {u.detail && <small className="muted"> {u.detail}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      <Help>
        Dates marked <span className="tag">expected</span> are worked out from last year (results from past results announcements to the SEC,
        dividends from the same dividend a year earlier) and can be a week or two out. Add announced dates as rows in the <code>Company notes</code> tab
        with Kind <code>Upcoming</code> and they replace the estimate.
      </Help>
    </div>
  );
}
