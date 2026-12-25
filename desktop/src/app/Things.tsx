/** What goes with the list of what you bought for your home: what to replace next, what that costs, and a new thing in the list. */
import { useMemo, useState, type ReactNode } from 'react';
import { costNow } from '../../../src/model/assetGroups';
import type { AssetRow } from '../../../src/model/extras';
import { fromDmy } from '../model/dates';
import type { Calc } from '../model/sheetCalc';
import { NotAFormula } from '../model/sheetFormula';
import { readTyped, typedText } from '../model/tabEdit';
import { cellIn, sizeOf, type Tab } from '../model/tabs';
import { isWhole, moreFields, replacing, roomsIn, rowsFor, usualLife, WHOLE, type Narrow, type NewThing, type Replacing, type Things, type Which } from '../model/things';
import { dollars, percent, plural } from './format';
import { Dialog } from './parts';
import { Choice } from './TableTools';
import { WHICH, whenDue } from './thingWords';

/** How many things a list has before the others are asked for. */
const LISTED = 8;
/** One thing that takes more than this part of all the money is worth a word. */
const LARGE = 1 / 3;

/** The part of the list that someone asked for. Null when it is all of it. */
export function useNarrowed(things: Things | null, tab: Tab, calc: Calc) {
  const [narrow, setNarrow] = useState(WHOLE);
  const [kept, keep] = useState<{ is: string; rows: ReadonlySet<number> | null }>({ is: '', rows: null });
  // What is typed doesn't take its row away under your hands. Only another choice does, or rows that come and go.
  const is = things && !isWhole(narrow) ? JSON.stringify([narrow, sizeOf(tab.cells).rows]) : '';
  const now = is === kept.is ? kept : { is, rows: is ? rowsFor(things!, tab, calc, narrow) : null };
  if (now !== kept) keep(now);
  return { narrow, setNarrow, only: now.rows };
}

interface ToolsProps {
  things: Things;
  narrow: Narrow;
  onNarrow: (n: Narrow) => void;
  /** Goes to the first of them. */
  onFirst: () => void;
  onAdd: () => void;
}

/** The part of the list to show, above the table. */
export function ThingsTools({ things, narrow, onNarrow, onFirst, onAdd }: ToolsProps) {
  return (
    <>
      <select aria-label="Room" value={narrow.room} onChange={(e) => onNarrow({ ...narrow, room: e.target.value })}>
        <option value="">All rooms</option>
        {roomsIn(things).map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      <select aria-label="Which ones" value={narrow.which} onChange={(e) => onNarrow({ ...narrow, which: e.target.value as Which })}>
        {(Object.keys(WHICH) as Which[]).map((w) => (
          <option key={w} value={w}>
            {WHICH[w]}
          </option>
        ))}
      </select>
      <input type="search" className="find" placeholder="Find" aria-label="Find in the list" value={narrow.find} onChange={(e) => onNarrow({ ...narrow, find: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onFirst()} />
      <button onClick={onAdd}>+ Add a purchase</button>
    </>
  );
}

interface PanelProps {
  things: Things;
  tab: Tab;
  calc: Calc;
  clock: () => Date;
  onGo: (row: number) => void;
  onNarrow: (n: Narrow) => void;
  onBought: (thing: AssetRow) => void;
}

/** Beside the table. */
export function ThingsPanel({ things, tab, calc, clock, onGo, onNarrow, onBought }: PanelProps) {
  const its = useMemo(() => replacing(things, clock()), [things, clock]);
  const [undated, unpriced] = useMemo(() => (['undated', 'unpriced'] as const).map((which) => rowsFor(things, tab, calc, { ...WHOLE, which }).size), [things, tab, calc]);
  const show = (which: Which) => (
    <button className="link" onClick={() => onNarrow({ ...WHOLE, which })}>
      Show them
    </button>
  );
  return (
    <>
      <Next its={its} onGo={onGo}>
        {undated > 0 && (
          <p className="small muted">
            {plural(undated, 'thing')} {undated === 1 ? 'has' : 'have'} no purchase date, so nothing says how old {undated === 1 ? 'it is' : 'they are'}. {show('undated')}
          </p>
        )}
        {unpriced > 0 && (
          <p className="small muted">
            {plural(unpriced, 'thing')} {unpriced === 1 ? 'has' : 'have'} no price, so {unpriced === 1 ? 'it counts' : 'they count'} as nothing here. {show('unpriced')}
          </p>
        )}
      </Next>
      {its.aside > 0 && <Costs its={its} />}
      {things.planned.length > 0 && <ToBuy planned={things.planned} onGo={onGo} onBought={onBought} />}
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
            <strong className="bad">{plural(over, 'thing')}</strong> {over === 1 ? 'is' : 'are'} past the years that {over === 1 ? 'it' : 'they'} usually {over === 1 ? 'lasts' : 'last'}. New ones cost about <strong>{dollars(overCost)}</strong>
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

const BY = { years: 'What it costs in each year', kinds: 'How much a year, by kind', rooms: 'How much a year, by room' };

function Costs({ its }: { its: Replacing }) {
  const [by, choose] = useState<keyof typeof BY>('years');
  const bars = by === 'years' ? its.years.map((y) => ({ name: String(y.year), n: y.cost, about: y.names.join(', ') || 'Nothing' })) : its[by].map((s) => ({ name: s.name, n: s.aside, about: plural(s.count, 'thing') }));
  const most = Math.max(...bars.map((b) => b.n), 1);
  return (
    <section className="card graph things">
      <h2>What replacing costs</h2>
      <p>
        With <strong>{dollars(its.aside)} a year</strong> put aside, there is money for each thing once it wears out.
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
      <ul className="bars">
        {bars.map((b) => (
          <li key={b.name} title={b.about}>
            <span>{b.name}</span>
            <i>
              <b style={{ width: `${(b.n / most) * 100}%` }} />
            </i>
            <span className="amount">{dollars(b.n)}</span>
          </li>
        ))}
      </ul>
      {by === 'years' && <p className="small muted">What is past its life counts in {its.years[0]?.year}. Prices rise {percent(its.rise)} a year.</p>}
    </section>
  );
}

function ToBuy({ planned, onGo, onBought }: { planned: AssetRow[]; onGo: (row: number) => void; onBought: (thing: AssetRow) => void }) {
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
            <button className="small" onClick={() => onBought(p)}>
              Bought it
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- a new thing ----

interface FormProps {
  things: Things;
  tab: Tab;
  /** What it was in the list of what to buy. */
  from?: AssetRow;
  today: string;
  onAdd: (typed: NewThing, name: string) => void;
  onClose: () => void;
}

const isNumber = (text: string) => {
  const { v, f } = readTyped(text);
  return typeof v === 'number' || f !== undefined;
};

export function PurchaseDialog({ things, tab, from, today, onAdd, onClose }: FormProps) {
  const { columns: at, all } = things;
  const more = useMemo(() => moreFields(tab, things), [tab, things]);
  const [typed, setTyped] = useState(() => ({
    item: from?.item ?? '',
    room: from?.room ?? '',
    brand: from && from.brand !== from.item ? from.brand : '',
    day: today.split('-').reverse().map(Number).join('/'),
    paid: from && Number.isFinite(costNow(from)) ? String(costNow(from)) : '',
    life: from && !from.lifeGuessed ? String(from.life) : '',
  }));
  const [others, setOthers] = useState<NewThing>(() => Object.fromEntries(more.map(({ col }) => [col, from ? typedText(cellIn(tab, from.row, col), undefined) : ''])));
  const [wrong, setWrong] = useState('');
  const set = (part: Partial<typeof typed>) => (setTyped({ ...typed, ...part }), setWrong(''));
  const usual = String(usualLife(things, typed.item, typed.room));
  /** What is in this column already, the most used first. */
  const had = (texts: string[]) => {
    const count = new Map<string, number>();
    for (const t of texts) if (t.trim()) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
  };
  const options = useMemo(() => ({
    item: had(all.map((r) => r.item)),
    room: roomsIn(things),
    brand: had(all.map((r) => r.brand)),
    ...Object.fromEntries(more.map(({ col }) => [col, had(all.map((r) => String(cellIn(tab, r.row, col)?.v ?? ''))).filter((t) => t.length < 40)])),
  }), [all, things, more, tab]) as Record<string, string[]>;
  const box = (key: string, name: string, value: string, onChange: (v: string) => void, how: { hint?: string; required?: boolean } = {}) => (
    <label key={key}>
      {name}
      <input value={value} list={options[key]?.length ? `had-${key}` : undefined} placeholder={how.hint} required={how.required} onChange={(e) => onChange(e.target.value)} />
      {options[key]?.length > 0 && (
        <datalist id={`had-${key}`}>
          {options[key].map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </label>
  );
  const add = () => {
    const [day, paid, life] = [typed.day.trim(), typed.paid.trim(), typed.life.trim() || usual];
    try {
      if (day && !fromDmy(day)) return setWrong('The date has to be a day, a month and a year, such as 24/12/2026.');
      if (paid && !isNumber(paid)) return setWrong('What you paid has to be an amount, such as 249.90, or a sum, such as =249.90-20.');
      if (!isNumber(life)) return setWrong('How long it lasts has to be a number of years.');
    } catch (e) {
      if (e instanceof NotAFormula) return setWrong(e.message);
      throw e;
    }
    const cells: [number | undefined, string][] = [[at.room, typed.room], [at.item, typed.item], [at.brand, typed.brand], [at.bought, day], [at.paid ?? at.price, paid], [at.life, life]];
    onAdd({ ...others, ...Object.fromEntries(cells.flatMap(([col, text]) => (col && text.trim() ? [[col, text.trim()]] : []))) }, typed.item.trim());
  };
  return (
    <Dialog title={from ? `Bought: ${from.item}` : 'Add a purchase'} onClose={onClose}>
      <form
        className="plan-form purchase"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div>
          {box('item', 'What it is', typed.item, (item) => set({ item }), { required: true })}
          {at.room && box('room', 'Room', typed.room, (room) => set({ room }))}
          {at.brand && box('brand', 'Brand', typed.brand, (brand) => set({ brand }))}
          {more.map(({ col, name }) => box(String(col), name, others[col], (v) => setOthers({ ...others, [col]: v })))}
          {at.bought && box('day', 'Bought on', typed.day, (day) => set({ day }), { hint: 'Day/month/year' })}
          {box('paid', 'Paid', typed.paid, (paid) => set({ paid }), { hint: 'Such as 249.90' })}
          {at.life && box('life', 'Lasts, in years', typed.life, (life) => set({ life }), { hint: typed.item.trim() ? `${usual}, as usual` : 'As long as usual' })}
        </div>
        <p className="small muted">
          {from ? `It moves from what you mean to buy to the end of the list in ${tab.name}` : `It goes at the end of the list in ${tab.name}`}, with the formulas that the others have.
        </p>
        {wrong && (
          <p role="alert" className="bad">
            {wrong}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{from ? 'Move it to the list' : 'Add it'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
