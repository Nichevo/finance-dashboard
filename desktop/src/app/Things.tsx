/** What goes with the list of what you bought for your home: which part of it to show, a new thing in it, and one that is gone. */
import { useMemo, useState } from 'react';
import { costNow } from '../../../src/model/assetGroups';
import type { AssetRow } from '../../../src/model/extras';
import { fromDmy } from '../model/dates';
import { lifespans, waysToGo } from '../model/lifespans';
import type { Calc } from '../model/sheetCalc';
import { NotAFormula } from '../model/sheetFormula';
import { readTyped, typedText } from '../model/tabEdit';
import { cellIn, sizeOf, type Tab } from '../model/tabs';
import { isWhole, moreFields, roomsIn, rowsFor, usualLife, WHOLE, type Narrow, type NewThing, type Things, type Which } from '../model/things';
import type { PartName } from '../model/listParts';
import { Dialog } from './parts';
import type { Asked } from './ThingDialogs';
import { lastedWords, WHICH } from './thingWords';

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

/** The lists of the tab by themselves, and the sheet that they stand in. */
export const PARTS = { things: 'Things', buy: 'To buy', upkeep: 'Upkeep', sheet: 'Whole sheet' } satisfies Record<PartName | 'sheet', string>;
export type Shown = keyof typeof PARTS;

interface ToolsProps {
  things: Things;
  shown: Shown;
  narrow: Narrow;
  onNarrow: (n: Narrow) => void;
  /** Goes to the first of them. */
  onFirst: () => void;
  onAsk: (asked: Asked) => void;
}

/** The part of the list to show, above the table. */
export function ThingsTools({ things, shown, narrow, onNarrow, onFirst, onAsk }: ToolsProps) {
  if (shown === 'buy') return null;
  if (shown === 'upkeep') return <button onClick={() => onAsk({ is: 'job' })}>+ Write down upkeep</button>;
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
      <button onClick={() => onAsk({ is: 'add' })}>+ Add a purchase</button>
    </>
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
  const spans = useMemo(() => lifespans(things, new Date(`${today}T00:00:00Z`)), [things, today]);
  const span = spans.find((s) => s.name.trim().toLowerCase() === typed.item.trim().toLowerCase());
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
        {span && <p className="small">{lastedWords(span, 'that you had')}</p>}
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

// ---- something is gone ----

interface GoneProps {
  things: Things;
  thing: AssetRow;
  today: string;
  onGone: (day: string, why: string) => void;
  onClose: () => void;
}

export function GoneDialog({ things, thing, today, onGone, onClose }: GoneProps) {
  const { ended, status } = things.columns;
  const [day, setDay] = useState(today.split('-').reverse().map(Number).join('/'));
  const [why, setWhy] = useState('');
  const [wrong, setWrong] = useState('');
  const ways = useMemo(() => waysToGo(things), [things]);
  const done = () => {
    const on = fromDmy(day.trim());
    if (ended && !on) return setWrong('The date has to be a day, a month and a year, such as 24/12/2026.');
    if (ended && Date.parse(on!) < thing.bought) return setWrong('That is before the day that you bought it.');
    onGone(ended ? day.trim() : '', why);
  };
  return (
    <Dialog title={`${thing.item} is gone`} onClose={onClose}>
      <form
        className="plan-form purchase"
        onSubmit={(e) => {
          e.preventDefault();
          done();
        }}
      >
        <div>
          {ended && (
            <label>
              Since
              <input value={day} placeholder="Day/month/year" onChange={(e) => (setDay(e.target.value), setWrong(''))} />
            </label>
          )}
          {status && (
            <label>
              What happened
              <input value={why} list="ways-to-go" placeholder="Such as Broken, Sold or Given away" onChange={(e) => setWhy(e.target.value)} />
              <datalist id="ways-to-go">
                {ways.map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </label>
          )}
        </div>
        <p className="small muted">It stays in the list, which says how long such things last. It no longer counts for what you have and what to replace.</p>
        {wrong && (
          <p role="alert" className="bad">
            {wrong}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">It’s gone</button>
        </footer>
      </form>
    </Dialog>
  );
}
