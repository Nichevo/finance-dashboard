import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import { groupTotals, readTax, taxChecklist, taxYearOf } from '../model/tax';
import { Table, Tile } from './investUi';

const MON = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);
const span = (y: number) => `${y - 1}–${String(y).slice(2)}`;
const day = (t: number) => {
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getUTCDate()} ${MON(d.getUTCMonth() + 1)} ${d.getUTCFullYear()}`;
};

/** Tax: what to collect this tax year, what's in, past years and how it works. */
export function TaxPage({ ledger, fmt, today = new Date() }: { ledger: Ledger; fmt: Fmt; today?: Date }) {
  const cfg = ledger.data.config;
  const years = useMemo(() => readTax(ledger.data.datasets?.tax, cfg), [ledger, cfg]);
  const current = taxYearOf(today);
  const choices = [...new Set([current, ...years.map((y) => y.year)])].filter((y) => y <= current).sort((a, b) => b - a);
  const [year, setYear] = useState(current);
  const check = useMemo(() => taxChecklist(years, year), [years, year]);
  const ty = years.find((y) => y.year === year);
  const totals = useMemo(() => groupTotals(years), [years]);

  if (!years.length) {
    return (
      <section className="card">
        <p className="muted">Add a "tax" dataset row pointing at your tax-tracking tab (one row per item: tax year, name, kind, date and amounts) to see this.</p>
        <TaxNotes />
      </section>
    );
  }

  const outstanding = check.items.filter((i) => i.have < i.expected);
  const recorded = (ty?.items ?? []).filter((i) => i.filled);
  const yearEnd = new Date(year, 2, 31);
  const daysLeft = Math.ceil((yearEnd.getTime() - today.getTime()) / 864e5);
  const shown = totals.filter((t) => t.year <= year).slice(-5);
  const groups = [...new Set(shown.flatMap((t) => Object.keys(t.groups).filter((g) => t.groups[g].amount)))];
  const sumYears = years.filter((y) => y.summary?.length && y.year <= year).slice(-5);
  const sumLabels = [...new Set(sumYears.flatMap((y) => y.summary!.map((s) => s.label)))];

  return (
    <>
      <div className="controls-row">
        <label className="select">
          <span>Tax year</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {choices.map((y) => <option key={y} value={y}>{span(y)}{y === current ? ' (this year)' : ''}</option>)}
          </select>
        </label>
      </div>
      <p className="lead">
        1 April {year - 1} to 31 March {year}.{' '}
        {check.total
          ? <><strong>{check.done} of {check.total}</strong> things that came in last year are in{outstanding.length ? <>, and <strong>{outstanding.length}</strong> {outstanding.length === 1 ? 'is' : 'are'} still to collect</> : ''}.</>
          : <>There's nothing from last year to compare with.</>}
      </p>
      <div className="tiles">
        <Tile label="Collected" value={`${check.done} of ${check.total}`} sub={outstanding.length ? `${outstanding.length} to go` : 'all in'} tone={outstanding.length ? undefined : 'good'} />
        <Tile label="Recorded this year" value={String(recorded.length)} sub={check.extra.length ? `${check.extra.length} new since last year` : 'items with figures'} />
        {year === current && <Tile label="Tax year ends" value={daysLeft > 0 ? `${daysLeft} days` : 'ended'} sub={`31 Mar ${year}`} />}
        {ty?.summary?.length ? <Tile label={ty.summary[ty.summary.length - 1].label} value={fmt.money(ty.summary[ty.summary.length - 1].value)} sub="from the filed summary" /> : null}
      </div>

      <section className="card">
        <h2>Still to collect</h2>
        {outstanding.length ? (
          <Table
            head={['Item', 'Status']}
            text={[1]}
            first="minmax(120px,1fr)"
            rows={outstanding.map((i) => ({
              key: `${i.name}|${i.kind}`,
              cells: [
                <span key="n">{i.name} <span className="muted small">{i.kind || i.group} · {i.months.length ? i.months.map(MON).join(', ') : 'yearly'}</span></span>,
                <span key="s" className={i.have ? '' : 'bad'}>{i.have ? `${i.have} of ${i.expected} in` : i.started ? 'row added, no figures' : 'not in yet'}</span>,
              ],
            }))}
          />
        ) : <p className="muted">Everything that came in last year is recorded.</p>}
        <p className="muted small">
          Based on what has figures in the tab for {span(year - 1)}, matched by name and kind, with the months they came last year. Yearly statements (interest, fund and retirement-fund tax statements) usually arrive after 31 March.
        </p>
      </section>

      <section className="card">
        <h2>Recorded for {span(year)}</h2>
        {recorded.length ? (
          <Table
            head={['Item', 'Type', 'Date', 'Income', 'Tax / credits', 'Document']}
            text={[1, 2]}
            rows={[...recorded].sort((a, b) => a.group.localeCompare(b.group) || (a.date || 0) - (b.date || 0)).map((i, k) => ({
              key: `${i.name}-${k}`,
              cells: [
                <span key="n">{i.name}{i.kind && <span className="muted small"> {i.kind}</span>}</span>,
                i.group,
                day(i.date),
                i.amount ? fmt.money(i.amount) : '–',
                i.tax ? fmt.money(i.tax) : '–',
                i.document ? '✓' : <span key="d" className="muted">–</span>,
              ],
            }))}
          />
        ) : <p className="muted">Nothing with figures yet.</p>}
        {check.extra.length > 0 && <p className="muted small">New this year: {check.extra.map((i) => i.name).join(', ')}.</p>}
      </section>

      {shown.length > 1 && (
        <section className="card">
          <h2>Year by year</h2>
          <Table
            head={['', ...shown.map((t) => span(t.year))]}
            rows={[
              ...groups.map((g) => ({ key: g, cells: [g, ...shown.map((t) => (t.groups[g]?.amount ? fmt.money(t.groups[g].amount) : '–'))] })),
              ...sumLabels.map((l) => ({
                key: `s-${l}`,
                bold: true,
                cells: [l, ...shown.map((t) => {
                  const v = years.find((y) => y.year === t.year)?.summary?.find((s) => s.label === l)?.value;
                  return v == null ? '–' : fmt.money(v);
                })],
              })),
            ]}
          />
          <p className="muted small">Income by type is added up from the items; the bold lines come from each year's filed summary row.</p>
        </section>
      )}

      <section className="card">
        <h2>How it works</h2>
        <TaxNotes />
      </section>
    </>
  );
}

function TaxNotes() {
  return (
    <ul className="notes">
      <li>The tax year runs 1 April to 31 March and is named by the year it ends.</li>
      <li>Interest: the bank or platform takes resident withholding tax (RWT) at the rate you gave them. If that rate is too low for your income, the difference is due when the year is squared up.</li>
      <li>NZ dividends: the gross dividend is the cash paid plus imputation credits (tax the company already paid) and any RWT. Both count as tax already paid.</li>
      <li>PIE funds (most managed funds and retirement funds) pay tax for you at your prescribed investor rate (PIR). With the right PIR there is usually nothing more to do; with a PIR that's too low, the income has to be included and squared up.</li>
      <li>Overseas shares: if they cost more than NZ$50,000 in total at any time in the year, foreign investment fund (FIF) rules usually apply instead of taxing dividends, typically 5% of the opening value. Below that, overseas dividends are taxed and overseas tax paid is a credit.</li>
      <li>Donations to approved charities of $5 or more earn a credit of a third of the amount, claimed with receipts after 31 March, up to four years back.</li>
      <li>Rental income is taxed on the profit after allowable costs such as rates, insurance, repairs and fees.</li>
      <li>Inland Revenue usually works out the year from what it already knows from late May. If you have income it doesn't see, such as rents, overseas income or a PIR that was too low, an individual return (IR3) is due by 7 July, or later with a tax agent, and any tax to pay is due the following 7 February.</li>
      <li>This is a guide to what the tab records, not tax advice. Check details and dates with Inland Revenue or your tax agent.</li>
    </ul>
  );
}
