import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { AssetShow, AssetSort } from '../model/extras';
import { skippedGroups } from '../model/assetGroups';
import { AssetGroups } from './AssetGroups';
import { assetRooms, dueShare, filterAssets, partnerView, readAssets, readEndedAssets, roomTotals, upcoming, yearsLeft } from '../model/extras';
import { planOf } from '../model/planOf';
import type { Reference } from '../model/reference';
import { Table, Tile } from './investUi';

const mon = (y: number, m: number) => `${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;

export function PartnerPage({ ledger, refs, fmt }: { ledger: Ledger; refs: Reference; fmt: Fmt }) {
  const plan = useMemo(() => planOf(ledger), [ledger]);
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

const SORTS: [AssetSort, string][] = [
  ['used', 'Most worn'],
  ['left', 'Fewest years left'],
  ['age', 'Oldest'],
  ['price', 'Replacement cost'],
  ['paid', 'Amount paid'],
  ['value', 'Value now'],
  ['room', 'Room'],
  ['item', 'Name'],
];

export function AssetsPage({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const today = useMemo(() => new Date(), []);
  const items = useMemo(() => readAssets(ledger.data.datasets?.assets, cfg, today), [ledger, cfg, today]);
  const ended = useMemo(() => readEndedAssets(ledger.data.datasets?.assets, cfg), [ledger, cfg]);
  const skip = useMemo(() => skippedGroups(cfg), [cfg]);
  const [q, setQ] = useState('');
  const [room, setRoom] = useState('');
  const [show, setShow] = useState<AssetShow>('all');
  const [sort, setSort] = useState<AssetSort>('used');
  const share = dueShare(cfg);
  const rooms = useMemo(() => assetRooms(items), [items]);
  const list = useMemo(() => filterAssets(items, { q, room, show, sort }, share), [items, q, room, show, sort, share]);
  const totals = useMemo(() => roomTotals(list, share), [list, share]);
  if (!items.length) return <Empty text={'Add an "assets" dataset row pointing at your purchases list (Room, Item, Purchase Date, Expected Life, …) to see this.'} />;
  const due = items.filter((a) => a.used >= share);
  const undated = items.filter((a) => !Number.isFinite(a.age)).length;
  const cost = due.reduce((s, a) => s + (Number.isFinite(a.price) ? a.price : 0), 0);
  const all = roomTotals(items, share).at(-1)!;
  const money = (x: number) => (Number.isFinite(x) && x !== 0 ? fmt.money(x) : '–');
  const filtered = list.length !== items.length;
  const years = (n: number) => (Number.isFinite(n) ? `${n.toFixed(1)} y` : '–');
  return (
    <>
      <div className="tiles">
        <Tile label="Things in use" value={String(items.length)} sub={all.paid ? `${fmt.money(all.paid)} paid` : undefined} />
        {all.paid > 0 && <Tile label="Value now" value={fmt.money(all.value)} sub={`losing about ${fmt.money(all.deprYear)} a year`} />}
        <Tile label={`At ${Math.round(share * 100)}%+ of expected life`} value={String(due.length)} tone={due.length ? 'bad' : undefined} sub={due.length ? 'worth planning to replace' : 'nothing due'} />
        {cost > 0 && <Tile label="To replace those" value={fmt.money(cost)} sub="at today's prices" />}
      </div>
      <section className="card">
        <div className="controls-row">
          <label className="select grow">
            <span>Search</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item, brand, group or status" />
          </label>
          <label className="select">
            <span>Room</span>
            <select value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">All rooms</option>
              {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <div className="select">
            <span>Show</span>
            <div className="segmented" role="group" aria-label="Show">
              <button aria-pressed={show === 'all'} onClick={() => setShow('all')}>All</button>
              <button aria-pressed={show === 'due'} onClick={() => setShow('due')}>Due</button>
              <button aria-pressed={show === 'over'} onClick={() => setShow('over')}>Past life</button>
              {(undated > 0 || show === 'undated') && <button aria-pressed={show === 'undated'} onClick={() => setShow('undated')}>No date</button>}
            </div>
          </div>
          <label className="select">
            <span>Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as AssetSort)}>
              {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
      </section>
      <AssetGroups list={list} endedList={ended} skip={skip} fmt={fmt} today={today} />
      <section className="card">
        <h2>Totals by room</h2>
        {filtered && <p className="muted small">For the {list.length} of {items.length} items shown.</p>}
        <Table
          head={['Room', 'Items', 'Due', 'Paid', 'Value now', 'Loses a year', 'To replace']}
          text={[0]}
          rows={totals.map((t) => ({
            key: t.room,
            bold: t.room === 'All rooms',
            cells: [t.room, String(t.count), t.due ? String(t.due) : '–', money(t.paid), money(t.value), money(t.deprYear), money(t.price)],
            tones: [undefined, undefined, t.due ? 'bad' : undefined],
          }))}
        />
        <p className="muted small">Value now spreads what you paid evenly over the expected life (straight-line), so it reaches $0 at the end of its life. To replace uses Replacement Cost, or Market Price when that's blank.</p>
      </section>
      <section className="card">
        <h2>{filtered ? `${list.length} of ${items.length} items` : 'Everything in use'}</h2>
        {list.length === 0 ? <p className="muted">Nothing matches.</p> : (
          <Table
            head={['Item', 'Used', 'Left', 'Paid', 'Value now', 'To replace', 'Bought', 'Age', 'Life']}
            rows={list.map((a, i) => ({
              key: `${a.item}-${i}`,
              bold: a.used >= share,
              cells: [
                <span key="n">{a.item}{a.brand && <span className="muted small"> {a.brand}</span>}<br /><span className="muted small">{[a.room, a.group, a.status].filter(Boolean).join(' · ')}</span></span>,
                Number.isFinite(a.used) ? `${Math.round(a.used * 100)}%` : '–', years(yearsLeft(a)), money(a.paid), money(a.value), money(a.price),
                a.bought || '–', years(a.age), `${a.life} y`,
              ],
              tones: [undefined, a.used >= share ? 'bad' : undefined, yearsLeft(a) < 0 ? 'bad' : undefined],
            }))}
          />
        )}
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
