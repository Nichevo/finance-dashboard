/** Beside the list of what you bought for your home: what to plan for, what there is, and how long such things last. */
import { useMemo, useState, type ReactNode } from 'react';
import { costNow } from '../../../src/model/assetGroups';
import type { AssetRow } from '../../../src/model/extras';
import { asShown } from '../model/asShown';
import { insurersList, listTotals, NO_ROOM, roomsOf, roomTable } from '../model/atHome';
import { betterLife, canGo, countOn, lifespans, type Lifespan } from '../model/lifespans';
import type { Calc } from '../model/sheetCalc';
import { removeRows } from '../model/tabRows';
import type { Tab } from '../model/tabs';
import { replacing, rowsFor, WHOLE, type Narrow, type Replacing, type Things, type Which } from '../model/things';
import { monthLabel } from '../model/dates';
import { cellName } from '../model/sheetFormula';
import type { Figures } from '../model/figures';
import { plannedAs } from '../model/planAhead';
import { dueJobs, jobsFor, upkeepAYear, toSetUp, upkeepByYear, type DueJob, type ToSetUp, type Upkeep } from '../model/upkeep';
import { dollars, list, percent, plural } from './format';
import type { Session } from './session';
import { Choice } from './TableTools';
import type { Asked } from './ThingDialogs';
import { readOver, useSaved } from './tableView';
import { aboutThing, aboutUpkeep, dueWords, inYears, lastedWords, namedThing, setUpWords, whenDue } from './thingWords';

/** How many things a list has before the others are asked for. */
const LISTED = 8;
/** One thing that takes more than this part of all the money is worth a word. */
const LARGE = 1 / 3;

const PARTS = { ahead: 'Plan ahead', held: 'What you have', spans: 'Lifespans' };

interface Kept {
  part: keyof typeof PARTS;
  /** The rooms that were ticked or not by hand, for what an insurer would pay for. */
  rooms: Record<string, boolean>;
  /** Things that don't need the upkeep that is usual for them, by name. */
  noUpkeep: string[];
}

interface PanelProps {
  things: Things;
  tab: Tab;
  calc: Calc;
  session: Session;
  /** What was done for these things. Null when the tab has no table for that. */
  upkeep: Upkeep | null;
  figures: Figures;
  /** The row that is selected in the table. */
  row: number;
  /** The whole sheet is shown, and not a list by itself. */
  isSheet: boolean;
  onGo: (row: number) => void;
  onNarrow: (n: Narrow) => void;
  onAsk: (asked: Asked) => void;
}

/** Beside the table. */
export function ThingsPanel(props: PanelProps) {
  const { things, session, row } = props;
  const [{ part, rooms, noUpkeep }, keep] = useSaved<Kept>('things-at-home', readOver<Kept>({ part: 'ahead', rooms: {}, noUpkeep: [] }));
  const now = session.clock();
  const spans = useMemo(() => lifespans(things, session.clock()), [things, session]);
  const thing = [...things.all, ...things.planned].find((r) => r.row === row);
  const due = useMemo(() => (props.upkeep ? dueJobs(props.upkeep, things, session.clock()) : []), [props.upkeep, things, session]);
  return (
    <>
      <Choice label="About these things" all={PARTS} value={PARTS[part] ? part : 'ahead'} onChoose={(p) => keep({ part: p })} />
      {thing && <ThisThing {...props} thing={thing} span={spans.find((s) => s.name.trim().toLowerCase() === thing.item.trim().toLowerCase())} due={due} now={now} />}
      {part === 'held' ? <Held {...props} ticked={rooms} onTick={(more) => keep({ rooms: { ...rooms, ...more } })} /> : part === 'spans' ? <Spans {...props} spans={spans} /> : <Ahead {...props} jobs={due} without={noUpkeep} onWithout={(names) => keep({ noUpkeep: names })} />}
    </>
  );
}

// ---- the one that is selected ----

function ThisThing({ things, thing, span, due, now, upkeep, figures, session, onAsk }: PanelProps & { thing: AssetRow; span?: Lifespan; due: DueJob[]; now: Date }) {
  const asset = things.inUse.find((a) => a.row === thing.row);
  const jobs = upkeep ? jobsFor(upkeep, thing.row) : [];
  const book = session.get().book;
  const planned = useMemo(() => (thing.gone ? [] : plannedAs(book, figures, thing.item)), [book, figures, thing]);
  const says = [
    aboutThing(thing, asset, span, now),
    aboutUpkeep(jobs, due.filter((d) => d.thing.row === thing.row)),
    planned.length ? [`In your plan: ${list(planned.map(({ month, cost }) => `${cost ? `${dollars(cost)} in ` : ''}${monthLabel(month)}`))}.`] : [],
  ].filter((s) => s.length);
  return (
    <section className="card graph things this-thing" aria-label="The selected row">
      <h2>
        {thing.item} {thing.brand && thing.brand !== thing.item && <small className="muted">{thing.brand}</small>}
      </h2>
      {says.map((s, i) => (
        <p key={i}>{s.join(' ')}</p>
      ))}
      {!thing.gone && (
        <footer>
          {thing.planned && (
            <button className="small" onClick={() => onAsk({ is: 'add', thing })}>
              Bought it…
            </button>
          )}
          {!thing.planned && (
            <button className="small" onClick={() => onAsk({ is: 'job', thing })}>
              Upkeep…
            </button>
          )}
          <button className="small" title="Put what a new one costs in a month of your plan" onClick={() => onAsk({ is: 'plan', thing })}>
            Plan it…
          </button>
          {!thing.planned && canGo(things) && (
            <button className="small" onClick={() => onAsk({ is: 'gone', thing })}>
              It’s gone…
            </button>
          )}
        </footer>
      )}
    </section>
  );
}

// ---- plan ahead ----

/** A click that shows a part of the list. */
const Show = ({ which, onNarrow }: { which: Which; onNarrow: (n: Narrow) => void }) => (
  <button className="link" onClick={() => onNarrow({ ...WHOLE, which })}>
    Show them
  </button>
);

/** The names of things that don't need any upkeep, and what changes that. */
interface Without {
  without: string[];
  onWithout: (names: string[]) => void;
}

function Ahead({ things, tab, calc, session, upkeep, jobs, without, onWithout, onGo, onNarrow, onAsk }: PanelProps & Without & { jobs: DueJob[] }) {
  const its = useMemo(() => replacing(things, session.clock()), [things, session]);
  const [undated, unpriced] = useMemo(() => (['undated', 'unpriced'] as const).map((which) => rowsFor(things, tab, calc, { ...WHOLE, which }).size), [things, tab, calc]);
  return (
    <>
      <Next its={its} onGo={onGo}>
        {undated > 0 && (
          <p className="small muted">
            {plural(undated, 'thing')} {undated === 1 ? 'has' : 'have'} no purchase date, so nothing says how old {undated === 1 ? 'it is' : 'they are'}. <Show which="undated" onNarrow={onNarrow} />
          </p>
        )}
        {unpriced > 0 && (
          <p className="small muted">
            {plural(unpriced, 'thing')} {unpriced === 1 ? 'has' : 'have'} no price, so {unpriced === 1 ? 'it counts' : 'they count'} as nothing here. <Show which="unpriced" onNarrow={onNarrow} />
          </p>
        )}
      </Next>
      <Jobs things={things} upkeep={upkeep} due={jobs} without={without} onWithout={onWithout} onGo={onGo} onAsk={onAsk} />
      {(its.aside > 0 || jobs.length > 0) && <Costs its={its} jobs={jobs} now={session.clock()} />}
      {things.planned.length > 0 && <ToBuy planned={things.planned} onGo={onGo} onAsk={onAsk} />}
    </>
  );
}

function Next({ its, onGo, children }: { its: Replacing; onGo: (row: number) => void; children: ReactNode }) {
  const [part, choose] = useState<'over' | 'ahead' | null>(null);
  const [isAll, setAll] = useState(false);
  const { over, overCost, due } = its;
  // Without a choice it is about what is over, for as long as there is any.
  const shown = part ?? (over ? 'over' : 'ahead');
  const all = due.filter((d) => d.years <= 0 === (shown === 'over'));
  const first = over ? due[0] : undefined;
  const isLarge = !!first && over > 1 && first.cost > overCost * LARGE;
  return (
    <section className="card graph things">
      <h2>What to replace next</h2>
      <p>
        {over ? (
          <>
            <strong className="bad">{plural(over, 'thing')}</strong> {over === 1 ? 'is' : 'are'} past the years that {over === 1 ? 'it' : 'they'} usually {over === 1 ? 'lasts' : 'last'}. {over === 1 ? 'A new one costs' : 'New ones cost'} about <strong>{dollars(overCost)}</strong>
            {isLarge && <>, and {dollars(first.cost)} of that is for “{first.thing.item}”</>}.
          </>
        ) : (
          'Nothing is past the years that it usually lasts.'
        )}
      </p>
      <Choice label="Which ones" all={{ over: `Past its life (${over})`, ahead: 'Coming up' }} value={shown} onChoose={(p) => (choose(p), setAll(false))} />
      <ul>
        {(isAll ? all : all.slice(0, LISTED)).map(({ thing, years, cost }) => (
          <li key={thing.row}>
            <Name thing={thing} onGo={onGo} />
            <span className="muted">{whenDue(years)}</span>
            <span className="amount">{Number.isFinite(cost) ? dollars(cost) : '–'}</span>
          </li>
        ))}
      </ul>
      {all.length === 0 && <p className="small muted">Nothing here.</p>}
      {all.length > LISTED && (
        <button className="link small" onClick={() => setAll(!isAll)}>
          {isAll ? `Only the first ${LISTED}` : `Show all ${all.length}`}
        </button>
      )}
      {children}
    </section>
  );
}

const Name = ({ thing: { item, brand, row }, onGo }: { thing: Pick<AssetRow, 'item' | 'brand' | 'row'>; onGo: (row: number) => void }) => (
  <button className="name" title={`Go to row ${row}`} onClick={() => onGo(row)}>
    {item} {brand !== item && <small className="muted">{brand}</small>}
  </button>
);

function Jobs({ things, upkeep, due, without, onWithout, onGo, onAsk }: Pick<PanelProps, 'things' | 'upkeep' | 'onGo' | 'onAsk'> & Without & { due: DueJob[] }) {
  const [isAll, setAll] = useState(false);
  const late = due.filter((d) => d.years <= 0).length;
  const rowOf = (row: number) => things.all.find((r) => r.row === row)!;
  const keyOf = ({ thing }: ToSetUp) => namedThing(rowOf(thing.row)).toLowerCase();
  const all = useMemo(() => toSetUp(upkeep, due, things), [upkeep, due, things]);
  const open = all.filter((s) => !without.includes(keyOf(s)));
  const isTwin = ({ thing }: ToSetUp) => all.some((s) => s.thing !== thing && s.thing.item === thing.item && s.thing.brand === thing.brand);
  return (
    <section className="card graph things">
      <h2>Upkeep</h2>
      {due.length > 0 && (
        <>
          <p>
            {late ? (
              <>
                <strong className="bad">{plural(late, 'job')}</strong> {late === 1 ? 'is' : 'are'} due.
              </>
            ) : (
              'Nothing is due now.'
            )}{' '}
            All of it comes to <strong>{dollars(upkeepAYear(due))} a year</strong>.
          </p>
          <ul className="to-buy jobs-due">
            {(isAll ? due : due.slice(0, LISTED)).map(({ job, thing, years }) => (
              <li key={`${thing.row} ${job.row}`}>
                <button className="name" title={`Go to row ${thing.row}`} onClick={() => onGo(thing.row)}>
                  {thing.item} <small className="muted">{[job.what, dueWords(years)].filter(Boolean).join(', ')}</small>
                </button>
                <span className="amount">{job.cost > 0 ? dollars(job.cost) : '–'}</span>
                <button className="small" onClick={() => onAsk({ is: 'job', thing: rowOf(thing.row), like: job })}>
                  Done
                </button>
              </li>
            ))}
          </ul>
          {due.length > LISTED && (
            <button className="link small" onClick={() => setAll(!isAll)}>
              {isAll ? `Only the first ${LISTED}` : `Show all ${due.length}`}
            </button>
          )}
        </>
      )}
      {open.length > 0 && (
        <>
          <p>{due.length ? 'Nothing says when these are due:' : 'These usually need something done, and nothing says when. The last time is enough, or none when you don’t know it.'}</p>
          <ul className="to-buy to-set-up">
            {open.slice(0, LISTED).map((s) => (
              <li key={s.thing.row}>
                <button className="name" title={`Go to row ${s.thing.row}`} onClick={() => onGo(s.thing.row)}>
                  {s.thing.item} {s.thing.brand && s.thing.brand !== s.thing.item && <small className="muted">{s.thing.brand}</small>}
                </button>
                <button className="link small" title={`Leave ${s.thing.item} out of this`} onClick={() => onWithout([...without, keyOf(s)])}>
                  Not needed
                </button>
                <button className="small" onClick={() => onAsk({ is: 'job', thing: rowOf(s.thing.row), setUp: s })}>
                  Set up…
                </button>
                <small className="muted">{[isTwin(s) && rowOf(s.thing.row).room, setUpWords(s)].filter(Boolean).join(': ')}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      {all.length > open.length && (
        <button className="link small" onClick={() => onWithout(without.filter((name) => !all.some((s) => keyOf(s) === name)))}>
          Show the {all.length - open.length} that {all.length - open.length === 1 ? 'needs' : 'need'} nothing
        </button>
      )}
      <p className="small muted">{due.length || open.length ? 'For anything else' : 'To see here when something is due again'}, click on a thing in the list and on “Upkeep…”.</p>
    </section>
  );
}

const BY = { years: 'What it costs in each year', kinds: 'What to put aside, by kind', rooms: 'What to put aside, by room' };

function Costs({ its, jobs, now }: { its: Replacing; jobs: DueJob[]; now: Date }) {
  const [by, choose] = useState<keyof typeof BY>('years');
  const upkeep = upkeepByYear(jobs, its.years.map((y) => y.year), now);
  const bars = by === 'years'
    ? its.years.map((y) => ({ name: String(y.year), n: y.cost, more: upkeep.get(y.year)!.cost, about: [y.names.join(', '), upkeep.get(y.year)!.names.join(', ')].filter(Boolean).join('. Upkeep: ') || 'Nothing' }))
    : its[by].map((s) => ({ name: s.name, n: s.aside, more: 0, about: plural(s.count, 'thing') }));
  const most = Math.max(...bars.map((b) => b.n + b.more), 1);
  const aYear = upkeepAYear(jobs);
  return (
    <section className="card graph things">
      <h2>What it all costs</h2>
      <p>
        With <strong>{dollars(its.aside)} a year</strong> put aside, there is money for each thing once it wears out.{aYear >= 0.5 && ` Upkeep takes another ${dollars(aYear)}.`}
      </p>
      <label className="beside">
        Show
        <select value={by} onChange={(e) => choose(e.target.value as keyof typeof BY)}>
          {(Object.keys(BY) as (keyof typeof BY)[]).map((k) => (
            <option key={k} value={k}>
              {BY[k]}
            </option>
          ))}
        </select>
      </label>
      {bars.some((b) => b.more > 0) && (
        <p className="small muted keys">
          <i className="bar" /> replacing <i className="bar upkeep" /> upkeep
        </p>
      )}
      <ul className="bars">
        {bars.map((b) => (
          <li key={b.name} title={b.about}>
            <span>{b.name}</span>
            <i>
              {b.n > 0 && <b style={{ width: `${(b.n / most) * 100}%` }} />}
              {b.more > 0 && <b className="upkeep" style={{ width: `${(b.more / most) * 100}%` }} />}
            </i>
            <span className="amount">{dollars(b.n + b.more)}</span>
          </li>
        ))}
      </ul>
      {by === 'years' && <p className="small muted">What is past its life counts in {its.years[0]?.year}. Prices rise {percent(its.rise)} a year.</p>}
    </section>
  );
}

function ToBuy({ planned, onGo, onAsk }: { planned: AssetRow[] } & Pick<PanelProps, 'onGo' | 'onAsk'>) {
  const costs = planned.map(costNow);
  const [total, unknown] = [costs.reduce((n, c) => n + (Number.isFinite(c) ? c : 0), 0), costs.filter((c) => !Number.isFinite(c)).length];
  return (
    <section className="card graph things">
      <h2>To buy</h2>
      <p>
        {plural(planned.length, 'thing')}, for about <strong>{dollars(total)}</strong>
        {unknown > 0 && ` without the ${unknown} that ${unknown === 1 ? 'has' : 'have'} no price`}.
      </p>
      <ul className="to-buy">
        {planned.map((p, i) => (
          <li key={p.row}>
            <Name thing={p} onGo={onGo} />
            <span className="amount">{Number.isFinite(costs[i]) ? dollars(costs[i]) : '–'}</span>
            <button className="small" onClick={() => onAsk({ is: 'add', thing: p })}>
              Bought it
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- what you have ----

function Held({ things, tab, calc, session, isSheet, onNarrow, onGo, ticked, onTick }: PanelProps & { ticked: Record<string, boolean>; onTick: (rooms: Record<string, boolean>) => void }) {
  const rooms = useMemo(() => roomsOf(things), [things]);
  const isIn = (name: string, isApart: boolean) => ticked[name] ?? !isApart;
  const its = rooms.filter((r) => isIn(r.name, r.isApart));
  const add = (of: (r: (typeof rooms)[number]) => number) => its.reduce((n, r) => n + of(r), 0);
  const [count, anew, paid] = [add((r) => r.count), add((r) => r.anew), add((r) => r.paid)];
  const apart = rooms.filter((r) => r.isApart && !isIn(r.name, true)).map((r) => r.name);
  const some = (which: Which) => rowsFor(things, tab, calc, { ...WHOLE, which }).size;
  const missing = useMemo(() => ({ unpriced: some('unpriced'), oldPrice: some('oldPrice'), maybeGone: some('maybeGone'), undated: some('undated') }), [things, tab, calc]); // eslint-disable-line react-hooks/exhaustive-deps
  const book = session.get().book;
  const table = useMemo(() => roomTable(book, tab, things), [book, tab, things]);
  const totals = useMemo(() => listTotals(tab, calc, things), [tab, calc, things]);
  const save = async () => {
    const today = session.today();
    const { bytes, count: n } = insurersList(things, tab, calc, its.map((r) => r.name), today, today);
    const name = await session.saveOwn(`For the insurer ${today}`, bytes);
    if (name) session.tell(`“${name}” has ${plural(n, 'thing')} in it. It is in ${session.get().settings?.folder ?? 'the folder of your master file'}.`);
  };
  return (
    <>
      <section className="card graph things">
        <h2>What you have</h2>
        <p>
          Buying the {plural(count, 'thing')} in {its.length === rooms.length ? 'all rooms' : 'the ticked rooms'} again costs about <strong>{dollars(anew)}</strong>. {anew === paid ? 'That is what you paid.' : `You paid ${dollars(paid)}.`}
        </p>
        <ul className="rooms">
          <li className="small muted" aria-hidden="true">
            <i />
            <span>Room</span>
            <span className="amount">Things</span>
            <span className="amount">Paid</span>
            <span className="amount">To buy again</span>
          </li>
          {rooms.map((r) => (
            <li key={r.name} className={isIn(r.name, r.isApart) ? undefined : 'muted'}>
              <input type="checkbox" aria-label={`Count ${r.name}`} checked={isIn(r.name, r.isApart)} onChange={(e) => onTick({ [r.name]: e.target.checked })} />
              <button className="name" disabled={r.name === NO_ROOM} title={r.name === NO_ROOM ? undefined : `Show only what is in ${r.name}`} onClick={() => onNarrow({ ...WHOLE, room: r.name, which: 'use' })}>
                {r.name}
              </button>
              <span className="amount muted">{r.count}</span>
              <span className="amount muted">{r.paid ? dollars(r.paid) : '–'}</span>
              <span className="amount">{r.anew ? dollars(r.anew) : '–'}</span>
            </li>
          ))}
        </ul>
        {apart.length > 0 && (
          <p className="small muted">
            {list(apart)} {apart.length === 1 ? 'isn’t' : 'aren’t'} ticked, because a house and cars have an insurance of their own.
          </p>
        )}
        <footer>
          <button disabled={!count} onClick={() => void save()}>
            Make a list for the insurer
          </button>
        </footer>
        <p className="small muted">A spreadsheet of what is ticked, room by room. A column that you add yourself, such as a serial number or where the receipt is, comes along.</p>
      </section>
      {totals.length > 0 && (
        <section className="card graph things">
          <h2>Totals of your list</h2>
          <ul className="totals">
            {totals.map((t) => (
              <li key={`${t.row} ${t.col}`} title={`${cellName(t.row, t.col)} of the sheet`}>
                <span>
                  {t.name} {t.misses > 0 && <small className="bad">without the last {t.misses === 1 ? 'thing' : plural(t.misses, 'thing')}</small>}
                </span>
                <span className="amount">{asShown(t.value, t.format)}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">These are formulas in your sheet, above or below the list.</p>
        </section>
      )}
      <section className="card graph things">
        <h2>What a claim would miss</h2>
        {Object.values(missing).every((n) => !n) && <p>Everything has a price and a date.</p>}
        {missing.unpriced > 0 && (
          <p>
            <strong>{plural(missing.unpriced, 'thing')}</strong> {missing.unpriced === 1 ? 'has' : 'have'} no price, so {missing.unpriced === 1 ? 'it counts' : 'they count'} as nothing. <Show which="unpriced" onNarrow={onNarrow} />
          </p>
        )}
        {missing.oldPrice > 0 && (
          <p>
            <strong>{plural(missing.oldPrice, 'thing')}</strong> only {missing.oldPrice === 1 ? 'has' : 'have'} what you paid more than five years ago. A new one can cost more. <Show which="oldPrice" onNarrow={onNarrow} />
          </p>
        )}
        {missing.undated > 0 && (
          <p>
            <strong>{plural(missing.undated, 'thing')}</strong> {missing.undated === 1 ? 'has' : 'have'} no purchase date. <Show which="undated" onNarrow={onNarrow} />
          </p>
        )}
        {missing.maybeGone > 0 && (
          <p>
            <strong>{plural(missing.maybeGone, 'thing')}</strong> may be gone: past {missing.maybeGone === 1 ? 'its' : 'their'} life, and you bought another one since. Click on one to say so{things.columns.status ? ', or type under its status that it is still there' : ''}. <Show which="maybeGone" onNarrow={onNarrow} />
          </p>
        )}
      </section>
      {table && (
        <section className="card graph things">
          <h2>Totals by room in the sheet</h2>
          <p>
            <button className="link" onClick={() => onGo(table.first)}>
              Rows {table.first} to {table.last}
            </button>{' '}
            {isSheet ? 'have' : 'of the whole sheet have'} totals by room as well, and no other cell looks at them. They can go, because they are here now.
          </p>
          <footer>
            <button onClick={() => session.plan((b) => removeRows(b, tab.name, table.first, table.last - table.first + 1).book, `taking the totals by room out of ${tab.name}`, `The totals by room are out of ${tab.name}.`)}>Take them out of the sheet</button>
          </footer>
        </section>
      )}
    </>
  );
}

// ---- how long things last ----

function Spans({ things, tab, spans, session, onNarrow, onGo }: PanelProps & { spans: Lifespan[] }) {
  const [open, setOpen] = useState('');
  const [isAll, setAll] = useState(false);
  const shown = isAll ? spans : spans.slice(0, LISTED + 4);
  const most = Math.max(1, ...shown.map((s) => Math.max(s.average, s.life)));
  const gone = things.all.filter((r) => r.gone).length;
  const count = spans.reduce((n, s) => n + s.past.length, 0);
  return (
    <section className="card graph things">
      <h2>How long things lasted</h2>
      {count > 0 ? (
        <>
          <p>From the day that you bought something to the day that it was gone, whatever the reason.</p>
          <p className="small muted keys">
            <i className="bar" /> lasted <i className="mark" /> what the list counts on
          </p>
          <ul className="bars spans">
            {shown.map((s) => (
              <Span key={s.name} span={s} most={most} isOpen={open === s.name} onOpen={() => setOpen(open === s.name ? '' : s.name)} onGo={onGo} onCount={things.columns.life ? (years) => session.plan((b) => countOn(b, tab, things, s, years), `counting on ${inYears(years)} for ${s.name}`, `The list counts on ${inYears(years)} for ${s.name} now.`) : undefined} />
            ))}
          </ul>
          {spans.length > shown.length || isAll ? (
            <button className="link small" onClick={() => setAll(!isAll)}>
              {isAll ? 'Show less' : `Show all ${spans.length}`}
            </button>
          ) : null}
        </>
      ) : (
        <p>Nothing that is gone has both the day that you bought it and the day that it went.{canGo(things) && ' Once something goes, click on it in the table, and on “It’s gone”.'}</p>
      )}
      {gone > count && (
        <p className="small muted">
          {gone - count} more {gone - count === 1 ? 'is' : 'are'} gone without both days, so nothing says how long {gone - count === 1 ? 'that' : 'those'} lasted. <Show which="gone" onNarrow={onNarrow} />
        </p>
      )}
    </section>
  );
}

function Span({ span, most, isOpen, onOpen, onGo, onCount }: { span: Lifespan; most: number; isOpen: boolean; onOpen: () => void; onGo: (row: number) => void; onCount?: (years: number) => void }) {
  const { name, past, average, life, now } = span;
  const better = betterLife(span);
  const oldest = now.find((a) => Number.isFinite(a.age));
  return (
    <>
      <li title={`${lastedWords(span, 'that you had')} The list counts on ${plural(life, 'year')}.`}>
        <button className="name" aria-expanded={isOpen} onClick={onOpen}>
          {name} {past.length > 1 && <small className="muted">{past.length}</small>}
        </button>
        <i>
          <b style={{ width: `${(average / most) * 100}%` }} />
          <s style={{ left: `${(life / most) * 100}%` }} />
        </i>
        <span className="amount">{inYears(average)}</span>
      </li>
      {isOpen && (
        <li className="more">
          <ul>
            {past.map((p) => (
              <li key={p.row}>
                <button className="link" title={`Go to row ${p.row}`} onClick={() => onGo(p.row)}>
                  {p.brand || `Row ${p.row}`}
                </button>
                <span className="muted">{p.status}</span>
                <span className="amount">{inYears(p.years)}</span>
              </li>
            ))}
          </ul>
          {oldest && (
            <p>
              {now.length === 1 ? 'The one' : `The oldest of the ${now.length}`} that you have is {inYears(oldest.age)} old.
            </p>
          )}
          <p>
            The list counts on {plural(life, 'year')}.{' '}
            {better !== null && onCount && (
              <button className="link" onClick={() => onCount(better)}>
                Count on {inYears(better)}
              </button>
            )}
          </p>
        </li>
      )}
    </>
  );
}
