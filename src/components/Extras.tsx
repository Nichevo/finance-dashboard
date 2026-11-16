import { useMemo } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import { dueShare, partnerView, readAssets, upcoming } from '../model/extras';
import { readPlan } from '../model/future';
import type { Reference } from '../model/reference';
import { Table, Tile } from './investUi';

const mon = (y: number, m: number) => `${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;

export function PartnerPage({ ledger, refs, fmt }: { ledger: Ledger; refs: Reference; fmt: Fmt }) {
  const plan = useMemo(() => readPlan(ledger.data.datasets?.plan, ledger.data.config), [ledger]);
  const p = useMemo(() => partnerView(ledger, plan, refs), [ledger, plan, refs]);
  if (!p) return <Empty text={'Set partner_from (or a reference row partner_from), partner_food and a partner block in plan_columns to see this.'} />;
  const change = p.food ? p.food.after - p.food.before : 0;
  return (
    <>
      <div className="tiles">
        {p.from && <Tile label="Two people modelled from" value={mon(p.from.year, p.from.month)} />}
        {p.food && <Tile label="Food a month, after" value={fmt.money(p.food.after)} sub={`${change >= 0 ? '+' : '−'}${fmt.money(Math.abs(change))} on the 12 months before`} />}
        {p.plan && <Tile label="Income in the plan" value={fmt.short(p.plan.income)} sub={`a year from ${p.plan.year} (age ${p.plan.age})`} />}
        {p.plan && <Tile label="Extra costs in the plan" value={fmt.short(p.plan.costs)} sub={`a year from ${p.plan.year}`} />}
      </div>
      {p.food && (
        <section className="card">
          <h2>Food before and after</h2>
          <p>Food averages {fmt.money(p.food.before)} a month in the 12 months before {mon(p.from!.year, p.from!.month)} and {fmt.money(p.food.after)} in the 12 months after, from the plan tab's forecast.</p>
        </section>
      )}
      {p.plan && (
        <section className="card">
          <h2>In the yearly plan</h2>
          <p>
            The plan counts {fmt.money(p.plan.income)} a year of income from {p.plan.year} to age {p.plan.lastAge}, and {fmt.money(p.plan.costs)} a year of extra food, travel, misc and fun spending.
            {' '}The what-if and job-loss sections on Future can switch this income off.
          </p>
        </section>
      )}
      {p.reference.length > 0 && (
        <section className="card">
          <h2>Reference</h2>
          <RefTable rows={p.reference} />
        </section>
      )}
    </>
  );
}

export function AssetsPage({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const items = useMemo(() => readAssets(ledger.data.datasets?.assets, cfg, new Date()), [ledger, cfg]);
  if (!items.length) return <Empty text={'Add an "assets" dataset row pointing at your purchases list (Room, Item, Purchase Date, Expected Life, …) to see this.'} />;
  const share = dueShare(cfg);
  const due = items.filter((a) => a.used >= share);
  const cost = due.reduce((s, a) => s + (Number.isFinite(a.price) ? a.price : 0), 0);
  return (
    <>
      <div className="tiles three">
        <Tile label="Things in use" value={String(items.length)} />
        <Tile label={`At ${Math.round(share * 100)}%+ of expected life`} value={String(due.length)} tone={due.length ? 'bad' : undefined} sub={due.length ? 'worth planning to replace' : 'nothing due'} />
        {cost > 0 && <Tile label="To replace those" value={fmt.money(cost)} sub="at today's listed prices" />}
      </div>
      <section className="card">
        <h2>Everything in use</h2>
        <Table
          head={['Item', 'Room', 'Bought', 'Age', 'Life', 'Used']}
          text={[1]}
          rows={items.map((a, i) => ({
            key: `${a.item}-${i}`,
            bold: a.used >= share,
            cells: [<span key="n">{a.item}{a.brand && <span className="muted small"> {a.brand}</span>}{a.status && <span className="muted small"> · {a.status}</span>}</span>, a.room, a.bought, `${a.age.toFixed(1)} y`, `${a.life} y`, `${Math.round(a.used * 100)}%`],
            tones: [undefined, undefined, undefined, undefined, undefined, a.used >= 1 ? 'bad' : a.used >= share ? 'bad' : undefined],
          }))}
        />
      </section>
    </>
  );
}

export function UpcomingPage({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const rows = useMemo(() => upcoming(ledger), [ledger]);
  if (!rows.length) return <Empty text="Nothing planned in the plan tab for the next 24 months." />;
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <section className="card">
      <h2>Next 24 months</h2>
      <p className="muted small">From the months after the last actual one: {fmt.money(total)} in all.</p>
      <Table
        head={['Month', 'Kind', 'Note', 'Amount']}
        text={[1, 2]}
        rows={rows.map((r, i) => ({ key: String(i), cells: [mon(r.year, r.month), r.kind, r.note, r.amount ? fmt.money(r.amount) : '–'] }))}
      />
    </section>
  );
}

export function ReferencePage({ refs }: { refs: Reference }) {
  if (!refs.rows.length) return <Empty text={'Add a "reference" dataset row pointing at a tab of reference figures (Key, Figure, Value, As at, Source, Group).'} />;
  const groups = [...new Set(refs.rows.map((r) => r.group || 'Other'))];
  return (
    <>
      {groups.map((g) => (
        <section className="card" key={g}>
          <h2>{g}</h2>
          <RefTable rows={refs.rows.filter((r) => (r.group || 'Other') === g)} />
        </section>
      ))}
      <p className="muted small">Kept in a tab of your sheet, so you can update them there. Figures with a key the app knows (inflation by year, payroll rate, pension ages, stress tests) are used in the calculations.</p>
    </>
  );
}

function RefTable({ rows }: { rows: Reference['rows'] }) {
  return (
    <Table
      head={['Figure', 'Value', 'As at', 'Source']}
      text={[1, 2, 3]}
      rows={rows.map((r) => ({ key: r.key, cells: [r.figure, r.value, r.asAt, <span key="s" className="muted small">{r.source}</span>] }))}
    />
  );
}

export function MethodPage() {
  return (
    <>
      <section className="card">
        <h2>Spending</h2>
        <ul className="notes">
          <li>Every figure comes from the plan tab's month and year rows. Months up to the latest bank statement month are actual; later months are the sheet's forecast.</li>
          <li>Categories and needs/wants groups are formulas over sheet columns, set in the AppConfig tab.</li>
          <li>Against budget: the outlook for the year is the year row (actual plus forecast). Pace spreads the target evenly over the months that are in.</li>
        </ul>
      </section>
      <section className="card">
        <h2>Investments</h2>
        <ul className="notes">
          <li>Your returns: monthly return = growth ÷ (last month's balance + half the money added), chained into years. Balances left out in <code>returns_exclude</code> (e.g. crypto) aren't counted.</li>
          <li>Payroll retirement contributions often show up as growth, because the sheet doesn't count them as money added. The adjusted return takes off an estimate (gross pay × the payroll rate in your reference figures).</li>
          <li>Platform returns leave out months where money moved between platforms without being counted as added, so they are a rough guide.</li>
          <li>Growth lines for funds and indices show how today's mix would have done, not money-weighted returns. Figures are before tax.</li>
        </ul>
      </section>
      <section className="card">
        <h2>Future</h2>
        <ul className="notes">
          <li>What-if and job loss work in today's dollars: return after tax = return − the tax drag, then inflation is taken off. Inheritances and other fixed amounts shrink with inflation.</li>
          <li>From two years before full retirement, a few years of spending are held at a lower, safer rate, as the yearly plan does.</li>
          <li>The plan check runs the yearly plan on its own terms (its own return, no tax drag or inflation), so its amounts are in future dollars.</li>
          <li>Job-loss runs ignore any benefit payments and stop new money into locked savings after the job is lost.</li>
          <li>Nothing here is financial advice; it lays out what the sheet's own numbers imply.</li>
        </ul>
      </section>
    </>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <section className="card">
      <p className="muted">{text}</p>
    </section>
  );
}
