import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { Txn } from '../model/merchants';
import { firstPageYear, pageYears, yearPage } from '../model/yearPage';
import { MonthBars } from './MonthBars';

const nameOf = (month: string) => MONTH_NAMES[Number(month.slice(5)) - 1];

/** One year on one page: what was kept, each month's left over, and what changed. */
export function YearPage({ ledger, txns, fmt }: { ledger: Ledger; txns: Txn[]; fmt: Fmt }) {
  const years = useMemo(() => pageYears(ledger), [ledger]);
  const [chosen, setChosen] = useState<number | null>(null);
  const year = chosen !== null && years.includes(chosen) ? chosen : firstPageYear(ledger);
  const page = useMemo(() => (year === null ? null : yearPage(ledger, txns, year)), [ledger, txns, year]);
  if (!page) return <section className="card"><p className="muted">There are no months with figures yet.</p></section>;

  // Hidden amounts still say which way they went.
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 && fmt.hidden ? '−' : ''}${fmt.money(n)}`;
  const soFar = page.upTo < 12;
  const until = MONTH_NAMES[page.upTo - 1];
  const known = page.months.filter((m) => Number.isFinite(m.left));
  const best = known.reduce<(typeof known)[number] | null>((a, m) => (m.left > (a?.left ?? 0) ? m : a), null);
  const over = known.filter((m) => m.left < 0);
  const worst = over.reduce<(typeof known)[number] | null>((a, m) => (m.left < (a?.left ?? 0) ? m : a), null);
  const against = soFar ? `the same months of ${page.year - 1}` : `${page.year - 1}`;
  const row = (name: string, sub: string, value: string, tone = '') => (
    <li key={name}>
      <div><strong>{name}</strong>{sub && <span className="muted small">{sub}</span>}</div>
      <strong className={`nowrap ${tone}`}>{value}</strong>
    </li>
  );
  const rows = [
    page.wentUp && row(`${page.wentUp.label} went up most`, `Against ${against}`, signed(page.wentUp.by), 'bad'),
    page.wentDown && row(`${page.wentDown.label} went down most`, `Against ${against}`, signed(page.wentDown.by), 'good'),
    page.biggest && row('Biggest single payment', `${page.biggest.merchant}, ${page.biggest.label.toLowerCase()}, ${MONTH_NAMES[page.biggest.month - 1]}`, fmt.money(page.biggest.amount)),
    page.stopped && row('Subscriptions that you stopped', page.stopped.names.join(', '), `${signed(-page.stopped.aMonth)} a month`, 'good'),
    page.investments !== null && row('Investments', `With what you put in, since the end of ${page.year - 1}`, signed(page.investments), page.investments < 0 ? 'bad' : 'good'),
  ].filter(Boolean);

  return (
    <>
      <label className="select">Year
        <select value={page.year} onChange={(e) => setChosen(Number(e.target.value))}>
          {years.map((y) => <option key={y} value={y}>{y}{y === ledger.lastActual?.year && ledger.lastActual.month < 12 ? ' so far' : ''}</option>)}
        </select>
      </label>

      <section className="card">
        <p className="year-kept">
          {page.kept >= 0
            ? <>You kept <strong>{fmt.pct(page.income ? page.kept / page.income : 0)}</strong> of what came in{soFar ? ` up to ${until}` : ''}: <strong>{fmt.money(page.kept)}</strong> of {fmt.money(page.income)}.</>
            : <>You spent <strong>{fmt.money(-page.kept)}</strong> more than the {fmt.money(page.income)} that came in{soFar ? ` up to ${until}` : ''}.</>}
        </p>
        <p className="muted small">
          {fmt.money(page.putAway)} went into investments and the loan, and {page.leftOver >= 0 ? `${fmt.money(page.leftOver)} was left over` : `${fmt.money(-page.leftOver)} came out of savings`}.
          {page.keptBefore !== null && ` In ${against} it was ${fmt.pct(page.keptBefore)}.`}
        </p>
      </section>

      <section className="card">
        <h2>Left over by month</h2>
        <p className="muted small">
          {best ? `${nameOf(best.month)} was the best month, with ${fmt.money(best.left)}.` : 'No month had anything left over.'}
          {worst && (over.length === 1 ? ` ${nameOf(worst.month)} went ${fmt.money(-worst.left)} over.` : ` ${over.length} months went over, ${nameOf(worst.month)} the most, by ${fmt.money(-worst.left)}.`)}
        </p>
        <MonthBars
          months={page.months.map((m) => m.month)}
          values={page.months.map((m) => m.left)}
          names={['Left over']}
          fmt={fmt.money}
          xFormat={nameOf}
          label={`What was left over in each month of ${page.year}`}
          withAxis={false}
          defaultAt={best ? page.months.indexOf(best) : undefined}
          colourOf={(i) => (page.months[i].left < 0 ? 'var(--bad)' : page.months[i] === best ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 40%, var(--card))')}
        />
        <p className="muted small">After spending, investing and the loan.</p>
      </section>

      {rows.length > 0 && (
        <section className="card">
          <h2>What changed</h2>
          <ul className="changes">{rows}</ul>
        </section>
      )}
    </>
  );
}
