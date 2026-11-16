import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { Reference } from '../model/reference';
import type { AssessLine, Assessment, TaxItem, TaxYear } from '../model/tax';
import { assess, defaultBrackets, employmentFromLedger, parseBrackets, SECTIONS, taxChecklist, taxYearOf } from '../model/tax';
import { Table, Tile } from './investUi';

const MON = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);
const span = (y: number) => `${y - 1}–${String(y).slice(2)}`;
const day = (t: number) => {
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getUTCDate()} ${MON(d.getUTCMonth() + 1)} ${d.getUTCFullYear()}`;
};
const sectionLabel = (k: string) => SECTIONS.find((s) => s.key === k)?.label ?? k;

/** The year laid out like IRD's assessment, for any year in the tab. */
function useAssessments(ledger: Ledger, refs: Reference, years: TaxYear[]) {
  return useMemo(() => {
    const m = new Map<number, Assessment>();
    for (const ty of years) {
      const own = refs.text(`tax_brackets_${ty.year}`);
      const brackets = (own && parseBrackets(own)) || defaultBrackets(ty.year);
      m.set(ty.year, assess(ty, brackets, employmentFromLedger(ledger, ty.year)));
    }
    return m;
  }, [ledger, refs, years]);
}

/** Tax: the year in IRD's layout with every line drillable, what to collect, past years and how it works. */
export function TaxPage({ ledger, refs, fmt, years, today = new Date() }: { ledger: Ledger; refs: Reference; fmt: Fmt; years: TaxYear[]; today?: Date }) {
  const current = taxYearOf(today);
  const choices = [...new Set([current, ...years.map((y) => y.year)])].filter((y) => y <= current).sort((a, b) => b - a);
  const [year, setYear] = useState(current);
  const [open, setOpen] = useState<string | null>(null);
  const check = useMemo(() => taxChecklist(years, year), [years, year]);
  const all = useAssessments(ledger, refs, years);
  const a = all.get(year) ?? null;
  const was = all.get(year - 1) ?? null;

  if (!years.length) {
    return (
      <section className="card">
        <p className="muted">Add a "tax" dataset row pointing at your tax-tracking tab (one row per item: tax year, income type, payer, date and amounts) to see this.</p>
        <TaxNotes />
      </section>
    );
  }

  const outstanding = check.items.filter((i) => i.have < i.expected);
  const daysLeft = Math.ceil((new Date(year, 2, 31).getTime() - today.getTime()) / 864e5);
  const lines = a ? [...a.income, ...a.credits, ...(a.pie ? [a.pie] : [])] : [];
  const sel = lines.find((l) => l.key === open) ?? (open === 'donations' && a?.donations ? { key: 'donations', label: 'Donations', value: a.donations.given, items: a.donations.items } : null);
  const pick = (y: number) => { setYear(y); setOpen(null); };

  return (
    <>
      <div className="controls-row">
        <label className="select">
          <span>Tax year</span>
          <select value={year} onChange={(e) => pick(Number(e.target.value))}>
            {choices.map((y) => <option key={y} value={y}>{span(y)}{y === current ? ' (this year)' : ''}</option>)}
          </select>
        </label>
      </div>
      <p className="lead">
        1 April {year - 1} to 31 March {year}.{' '}
        {a?.result != null
          ? <>On these figures the year works out to <strong className={a.result > 0 ? 'bad' : 'good'}>{a.result > 0 ? `${fmt.money(a.result)} to pay` : `a ${fmt.money(-a.result)} refund`}</strong>{year === current ? ' so far' : ''}.</>
          : a ? <>Total income so far is <strong>{fmt.money(a.totalIncome)}</strong>.</> : <>Nothing recorded yet.</>}
        {a?.filed != null && <> The filed figure was {fmt.money(a.filed)}.</>}
      </p>
      <div className="tiles">
        <Tile label="Total income" value={a ? fmt.money(a.totalIncome) : '–'} sub={was ? `${fmt.money(was.totalIncome)} the year before` : undefined} />
        <Tile label="Tax credits" value={a ? fmt.money(a.totalCredits) : '–'} sub="tax already paid" />
        <Tile label="Collected" value={`${check.done} of ${check.total}`} sub={outstanding.length ? `${outstanding.length} to go` : 'all in'} tone={outstanding.length ? undefined : 'good'} />
        {year === current && <Tile label="Tax year ends" value={daysLeft > 0 ? `${daysLeft} days` : 'ended'} sub={`31 Mar ${year}`} />}
      </div>

      {a && <AssessmentCard a={a} was={was} fmt={fmt} open={open} onOpen={(k) => setOpen(open === k ? null : k)} />}
      {sel && a && <Inside line={sel} year={year} last={years.find((y) => y.year === year - 1)} fmt={fmt} onClose={() => setOpen(null)} />}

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
                <span key="n">{i.name} <span className="muted small">{i.kind || sectionLabel(i.section)} · {i.months.length ? i.months.map(MON).join(', ') : 'yearly'}</span></span>,
                <span key="s" className={i.have ? '' : 'bad'}>{i.have ? `${i.have} of ${i.expected} in` : i.started ? 'row added, no figures' : 'not in yet'}</span>,
              ],
            }))}
          />
        ) : <p className="muted">Everything that came in last year is recorded.</p>}
        <p className="muted small">
          Based on what has figures for {span(year - 1)}, matched by name and kind, with the months they came last year. Yearly statements (interest, fund and retirement-fund tax statements) usually arrive after 31 March.
          {check.extra.length > 0 && <> New this year: {check.extra.map((i) => i.name).join(', ')}.</>}
        </p>
      </section>

      <YearByYear all={all} year={year} fmt={fmt} />

      <section className="card">
        <h2>How it works</h2>
        <TaxNotes />
      </section>
    </>
  );
}

const signed = (fmt: Fmt, n: number) => (n > 0 ? `${fmt.money(n)} to pay` : `${fmt.money(-n)} refund`);

/** IRD's order: income by type, total, tax on it, credits, then the result. Every line with items opens. */
function AssessmentCard({ a, was, fmt, open, onOpen }: { a: Assessment; was: Assessment | null; fmt: Fmt; open: string | null; onOpen: (k: string) => void }) {
  const prev = (k: string, list: 'income' | 'credits') => was?.[list].find((l) => l.key === k)?.value;
  const btn = (l: AssessLine) => (l.items.length
    ? <button key="b" className="link-btn" aria-expanded={open === l.key} onClick={() => onOpen(l.key)}>{l.label}</button>
    : <span key="b">{l.label}{l.note && <span className="muted small"> · {l.note}</span>}</span>);
  const money = (n: number | null | undefined) => (n == null ? '–' : fmt.money(n));
  const heading = (k: string, text: string) => ({ key: k, cells: [<strong key="h" className="muted small">{text}</strong>, '', ''] });
  const rows = [
    heading('h-inc', 'INCOME'),
    ...a.income.map((l) => ({ key: l.key, cells: [btn(l), money(l.value), money(prev(l.key, 'income'))] })),
    { key: 'total', bold: true, cells: ['Total income', money(a.totalIncome), money(was?.totalIncome)] },
    { key: 'tax', cells: [<span key="t">Tax on that income{a.taxFrom === 'summary' && <span className="muted small"> · from the summary row</span>}</span>, money(a.tax), money(was?.tax)] },
    heading('h-cred', 'LESS TAX ALREADY PAID'),
    ...a.credits.map((l) => ({ key: `c-${l.key}`, cells: [btn(l), money(l.value), money(prev(l.key, 'credits'))] })),
    { key: 'credits', bold: true, cells: ['Total tax credits', money(a.totalCredits), money(was?.totalCredits)] },
    {
      key: 'result',
      bold: true,
      cells: [a.result == null || a.result <= 0 ? 'Refund' : 'Tax to pay', a.result == null ? '–' : fmt.money(Math.abs(a.result)), was?.result == null ? '–' : signed(fmt, was.result)],
      tones: [undefined, a.result == null ? undefined : a.result > 0 ? 'bad' : 'good', undefined],
    },
  ];
  return (
    <section className="card">
      <h2>{span(a.year)} the way IRD sets it out</h2>
      <Table head={['', span(a.year), span(a.year - 1)]} rows={rows} />
      {(a.pie || a.donations) && (
        <>
          <h3>Outside the calculation</h3>
          <Table
            head={['', span(a.year), span(a.year - 1)]}
            rows={[
              ...(a.pie ? [{ key: 'pie', cells: [btn({ ...a.pie, label: 'PIE income (taxed in the fund)' }), fmt.money(a.pie.value), money(was?.pie?.value)] }] : []),
              ...(a.donations ? [{ key: 'don', cells: [<button key="d" className="link-btn" onClick={() => onOpen('donations')}>Donation credit (⅓)</button>, fmt.money(a.donations.credit), money(was?.donations?.credit)] }] : []),
            ]}
          />
        </>
      )}
      <p className="muted small">
        Tap a line to see the payers and statements behind it; the last column there is the same payer last year. PIE income is taxed inside the fund at your PIR, and donation credits are claimed separately. Tax on income uses the rates for the year
        {a.taxFrom === 'rates' ? '' : ' (no rates set for this year: add tax_brackets_' + a.year + ' to your reference figures)'}; IRD's own assessment is what counts.
      </p>
    </section>
  );
}

/** The items behind one line, with the same payers last year. */
function Inside({ line, year, last, fmt, onClose }: { line: AssessLine; year: number; last: TaxYear | undefined; fmt: Fmt; onClose: () => void }) {
  const sections = new Set(line.items.map((i) => i.section));
  const before = (last?.items ?? []).filter((i) => i.filled && sections.has(i.section));
  const lastFor = (i: TaxItem) => before.filter((b) => b.name.toLowerCase() === i.name.toLowerCase()).reduce((s, b) => s + b.gross, 0);
  const has = (f: (i: TaxItem) => number) => line.items.some((i) => f(i) !== 0);
  const cols: [string, (i: TaxItem) => number][] = [
    ['Gross', (i) => i.gross],
    ...(has((i) => i.deducted) ? [['Deducted', (i: TaxItem) => i.deducted] as [string, (i: TaxItem) => number]] : []),
    ...(has((i) => i.credits) ? [['Credits', (i: TaxItem) => i.credits] as [string, (i: TaxItem) => number]] : []),
    ...(has((i) => i.expenses) ? [['Expenses', (i: TaxItem) => i.expenses] as [string, (i: TaxItem) => number]] : []),
  ];
  const sorted = [...line.items].sort((a, b) => b.gross - a.gross || (a.date || 0) - (b.date || 0));
  const gone = [...new Set(before.map((b) => b.name))].filter((n) => !line.items.some((i) => i.name.toLowerCase() === n.toLowerCase()));
  return (
    <section className="card">
      <div className="card-head">
        <h2>{line.label}</h2>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <Table
        head={['Payer', ...cols.map(([h]) => h), span(year - 1), 'Doc']}
        first="minmax(110px,1fr)"
        rows={[
          ...sorted.map((i, k) => ({
            key: `${i.name}-${k}`,
            cells: [
              <span key="n">{i.name}{(i.date || i.kind) && <span className="muted small"> {Number.isFinite(i.date) ? day(i.date) : i.kind}</span>}</span>,
              ...cols.map(([, f]) => (f(i) ? fmt.money(f(i)) : '–')),
              lastFor(i) ? fmt.money(lastFor(i)) : '–',
              i.document ? '✓' : <span key="d" className="muted">–</span>,
            ],
          })),
          {
            key: 'total',
            bold: true,
            cells: ['Total', ...cols.map(([, f]) => fmt.money(line.items.reduce((s, i) => s + f(i), 0))), fmt.money(before.reduce((s, b) => s + b.gross, 0)), ''],
          },
        ]}
      />
      {gone.length > 0 && <p className="muted small">Last year but not yet this year: {gone.join(', ')}.</p>}
    </section>
  );
}

function YearByYear({ all, year, fmt }: { all: Map<number, Assessment>; year: number; fmt: Fmt }) {
  const shown = [...all.values()].filter((a) => a.year <= year).sort((a, b) => a.year - b.year).slice(-5);
  if (shown.length < 2) return null;
  const labels = [...new Set(shown.flatMap((a) => a.income.map((l) => l.label)))];
  const cell = (n: number | null | undefined) => (n == null ? '–' : fmt.money(n));
  return (
    <section className="card">
      <h2>Year by year</h2>
      <Table
        head={['', ...shown.map((a) => span(a.year))]}
        rows={[
          ...labels.map((l) => ({ key: l, cells: [l, ...shown.map((a) => cell(a.income.find((x) => x.label === l)?.value))] })),
          { key: 'ti', bold: true, cells: ['Total income', ...shown.map((a) => cell(a.totalIncome))] },
          { key: 'tx', cells: ['Tax on income', ...shown.map((a) => cell(a.tax))] },
          { key: 'cr', cells: ['Tax credits', ...shown.map((a) => cell(a.totalCredits))] },
          { key: 'rs', bold: true, cells: ['To pay (refund −)', ...shown.map((a) => cell(a.result))] },
          ...(shown.some((a) => a.filed != null) ? [{ key: 'fl', cells: ['Filed figure', ...shown.map((a) => cell(a.filed))] }] : []),
          ...(shown.some((a) => a.pie) ? [{ key: 'pie', cells: ['PIE income', ...shown.map((a) => cell(a.pie?.value))] }] : []),
        ]}
      />
    </section>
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
