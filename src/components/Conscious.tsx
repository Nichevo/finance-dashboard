import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { CspLine, CspTotal, CspYearKind } from '../model/conscious';
import { cspData, cspNetWorth, cspSummary, cspYears, periodMonths } from '../model/conscious';
import { fromMonthIndex } from '../data/ledger';

const STORE = 'dashboard.csp.whatif.v1';

/** What-if amounts per line, kept per month so they apply to any year and either view. */
function loadWhatIf(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === 'number' && Number.isFinite(n))) as Record<string, number>;
  } catch {
    return {};
  }
}
function saveWhatIf(v: Record<string, number>) {
  try {
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    /* storage unavailable: what-ifs last for this visit */
  }
}

const mon = (i: number) => {
  const { year, month } = fromMonthIndex(i);
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${year}`;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const STATUS = { below: 'below the guide', in: 'in the guide', above: 'above the guide' } as const;

export function ConsciousSpending({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const years = useMemo(() => cspYears(ledger), [ledger]);
  const last = ledger.lastActual;
  const [year, setYear] = useState(() => (last ? (last.month === 12 ? last.year : last.year - 1) : years[0]));
  const [kind, setKind] = useState<CspYearKind>('calendar');
  const [forecast, setForecast] = useState(false);
  const [perMonth, setPerMonth] = useState(true);
  const [whatIf, setWhatIf] = useState<Record<string, number>>(loadWhatIf);

  const period = { year, kind, forecast };
  const data = useMemo(() => cspData(ledger, { year, kind, forecast }), [ledger, year, kind, forecast]);
  const net = useMemo(() => cspNetWorth(ledger, { year, kind, forecast }), [ledger, year, kind, forecast]);
  const range = periodMonths(ledger, period);
  const months = data.months;
  // Shown amounts: a monthly average or the period's total. What-ifs are stored per month.
  const show = (total: number) => (perMonth ? total / Math.max(1, months) : total);
  const actual = useMemo(() => cspSummary(data.lines), [data]);
  const wi = useMemo(() => cspSummary(data.lines, Object.fromEntries(Object.entries(whatIf).map(([k, v]) => [k, v * months]))), [data, whatIf, months]);
  const anyWhatIf = Object.keys(whatIf).length > 0;

  const setLine = (id: string, raw: string) => {
    const next = { ...whatIf };
    const n = Number(raw.replace(/[$,\s]/g, ''));
    if (raw.trim() === '' || !Number.isFinite(n)) delete next[id];
    else next[id] = perMonth ? n : n / Math.max(1, months);
    setWhatIf(next);
    saveWhatIf(next);
  };
  const reset = () => {
    setWhatIf({});
    saveWhatIf({});
  };

  if (!months) {
    return <p className="muted pad">No months in the plan tab for that period.</p>;
  }
  const unit = perMonth ? 'a month' : kind === 'tax' ? 'for the tax year' : 'for the year';

  return (
    <div className="csp">
      <section className="card">
        <div className="controls-row">
          <label className="select">
            <span>{kind === 'tax' ? 'Tax year ending March' : 'Year'}</span>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <div className="select">
            <span>Year runs</span>
            <div className="segmented" role="group" aria-label="Year runs">
              <button aria-pressed={kind === 'calendar'} onClick={() => setKind('calendar')}>Jan–Dec</button>
              <button aria-pressed={kind === 'tax'} onClick={() => setKind('tax')}>Apr–Mar</button>
            </div>
          </div>
          <div className="select">
            <span>Show</span>
            <div className="segmented" role="group" aria-label="Show amounts">
              <button aria-pressed={perMonth} onClick={() => setPerMonth(true)}>Per month</button>
              <button aria-pressed={!perMonth} onClick={() => setPerMonth(false)}>Per year</button>
            </div>
          </div>
        </div>
        <label className="check small">
          <input type="checkbox" checked={forecast} onChange={(e) => setForecast(e.target.checked)} /> Include planned months after the last actual one
        </label>
        <p className="muted small">
          {mon(range.from)} to {mon(range.from + months - 1)}, {months} month{months === 1 ? '' : 's'}. {perMonth ? 'Amounts are monthly averages.' : 'Amounts are totals.'}
          {' '}Type in the What if column to try a change; it's kept on this device.
          {anyWhatIf && <> <button className="ghost small" onClick={reset}>Clear what-ifs</button></>}
        </p>
      </section>

      <div className="csp-overview">
        {actual.sections.map((s, i) => <Overview key={s.key} a={s} w={wi.sections[i]} changed={anyWhatIf} />)}
      </div>

      {net && (
        <section className="card csp-card">
          <Head title="Net worth" right={`${MONTH_NAMES[net.asOf.month - 1].slice(0, 3)} ${net.asOf.year}`} />
          <Row label="Investments" note="all investment balances" a={fmt.money(net.investments)} />
          {net.debt !== 0 && <Row label="Debt" note="mortgage and loans" a={fmt.money(-net.debt)} />}
          <Row total label="Total net worth" a={fmt.money(net.total)} />
        </section>
      )}

      <section className="card csp-card">
        <Head title="Income" right={unit} />
        {data.gross != null && <Row label="Gross income" note="before tax" a={fmt.money(show(data.gross))} />}
        {actual.incomeLines.map((l) => (
          <LineRow key={l.id} line={l} fmt={fmt} show={show} value={whatIf[l.id]} perMonth={perMonth} months={months} onChange={setLine} />
        ))}
        <Row total label="Net income (take-home)" a={fmt.money(show(actual.income))} w={anyWhatIf ? fmt.money(show(wi.income)) : undefined} />
      </section>

      {actual.sections.map((s, i) => (
        <Section key={s.key} a={s} w={wi.sections[i]} fmt={fmt} show={show} whatIf={whatIf} perMonth={perMonth} months={months} onChange={setLine} anyWhatIf={anyWhatIf} />
      ))}

      <p className="muted small">
        Guides are the usual conscious spending plan ranges, as a share of take-home pay. Lines come from csp rows in the AppConfig tab; spending not on a line shows as Miscellaneous (needs) or guilt-free spending (wants), so the sections add up to your total spending. What is left of take-home pay after every section counts as a savings goal.
      </p>
    </div>
  );
}

function Head({ title, right }: { title: string; right?: string }) {
  return (
    <div className="csp-head">
      <span>{title}</span>
      {right && <span className="csp-head-right">{right}</span>}
    </div>
  );
}

function Row({ label, note, a, w, total }: { label: string; note?: string; a: string; w?: string; total?: boolean }) {
  return (
    <div className={`csp-row${total ? ' total' : ''}`}>
      <span className="csp-name">{label}{note && <span className="muted small"> ({note})</span>}</span>
      <span className="csp-num">{a}</span>
      <span className="csp-num csp-wi">{w ?? ''}</span>
    </div>
  );
}

function Overview({ a, w, changed }: { a: CspTotal; w: CspTotal; changed: boolean }) {
  const tone = (s: CspTotal) => (s.status === 'in' ? 'good' : 'warn');
  return (
    <div className="tile">
      <span className="tile-label">{a.label}</span>
      <span className="tile-value">{pct(a.share)}</span>
      <span className={`tile-sub ${tone(a)}`}>guide {a.guide}, {STATUS[a.status]}</span>
      {changed && Math.abs(w.share - a.share) > 0.0005 && <span className={`tile-sub ${tone(w)}`}>what if: {pct(w.share)}</span>}
    </div>
  );
}

function Section({ a, w, fmt, show, whatIf, perMonth, months, onChange, anyWhatIf }: {
  a: CspTotal; w: CspTotal; fmt: Fmt; show: (n: number) => number; whatIf: Record<string, number>;
  perMonth: boolean; months: number; onChange: (id: string, raw: string) => void; anyWhatIf: boolean;
}) {
  const wById = new Map(w.lines.map((l) => [l.id, l]));
  return (
    <section className="card csp-card">
      <Head title={`${a.label} (${a.guide} of take-home)`} right="Actual · What if" />
      {a.lines.map((l) => (
        <LineRow key={l.id} line={l} fmt={fmt} show={show} value={whatIf[l.id]} perMonth={perMonth} months={months} onChange={onChange} derivedWhatIf={l.derived ? wById.get(l.id)?.amount : undefined} />
      ))}
      <div className="csp-row total">
        <span className="csp-name">{a.label} total</span>
        <span className="csp-num">{fmt.money(show(a.amount))}<span className={`csp-pct ${a.status === 'in' ? 'good' : 'warn'}`}>{pct(a.share)}</span></span>
        <span className="csp-num csp-wi">{anyWhatIf ? <>{fmt.money(show(w.amount))}<span className={`csp-pct ${w.status === 'in' ? 'good' : 'warn'}`}>{pct(w.share)}</span></> : ''}</span>
      </div>
    </section>
  );
}

function LineRow({ line, fmt, show, value, perMonth, months, onChange, derivedWhatIf }: {
  line: CspLine; fmt: Fmt; show: (n: number) => number; value: number | undefined; perMonth: boolean; months: number;
  onChange: (id: string, raw: string) => void; derivedWhatIf?: number;
}) {
  const [open, setOpen] = useState(false);
  const shown = value == null ? '' : String(Math.round(perMonth ? value : value * months));
  const parts = line.parts.filter((p) => Math.abs(p.amount) >= 0.5);
  const canOpen = parts.length > 1 || (parts.length === 1 && parts[0].label !== line.label);
  return (
    <>
      <div className="csp-row">
        <span className="csp-name">
          {canOpen ? (
            <button className="csp-open" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span aria-hidden="true">{open ? '▾' : '▸'}</span> {line.label}
            </button>
          ) : line.label}
        </span>
        <span className="csp-num">{fmt.money(show(line.amount))}</span>
        <span className="csp-num csp-wi">
          {line.derived ? (
            derivedWhatIf != null && <span className="muted">{fmt.money(show(derivedWhatIf))}</span>
          ) : (
            <input
              key={`${line.id}-${perMonth}-${months}`}
              className="csp-input"
              inputMode="decimal"
              defaultValue={shown}
              aria-label={`What if for ${line.label}`}
              onBlur={(e) => onChange(line.id, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            />
          )}
        </span>
      </div>
      {open && parts.map((p, i) => (
        <div className="csp-row part" key={i}>
          <span className="csp-name">{p.label}</span>
          <span className="csp-num">{fmt.money(show(p.amount))}</span>
          <span />
        </div>
      ))}
    </>
  );
}
