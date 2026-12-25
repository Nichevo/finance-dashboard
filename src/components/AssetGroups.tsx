import { useEffect, useMemo, useState } from 'react';
import type { Fmt } from '../format';
import type { EndedItem } from '../model/assetGroups';
import { ASSET_DEFS, costNow, firstYear, groupSummaries, itemValueAt, replacements, replacementsByYear, sinkingFund, valueCurves } from '../model/assetGroups';
import type { Asset } from '../model/extras';
import type { Assumptions } from '../model/scenario';
import { defaultsOf, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { Table } from './investUi';
import { LineChart } from './LineChart';
import { CATEGORY_COLOURS } from './Sankey';

const KEY = 'dashboard.assets.whatif.v1';
const PICK_KEY = 'dashboard.assets.groups.v1';

interface Picks {
  /** Groups left out (lower case). Null until changed on this device: then the asset_skip_groups setting applies. */
  off: string[] | null;
  /** First year on the value chart (0 = from the oldest purchase). */
  from: number;
  /** Group by kind of thing (from its name or room) or simply by room. */
  by: 'kind' | 'room';
  /** Rooms left out when grouping by room (lower case). */
  offRooms: string[];
}

function loadPicks(): Picks {
  try {
    return { off: null, from: 0, by: 'kind', offRooms: [], ...(JSON.parse(localStorage.getItem(PICK_KEY) ?? '{}') as Partial<Picks>) };
  } catch {
    return { off: null, from: 0, by: 'kind', offRooms: [] };
  }
}

function loadSaved(): Assumptions {
  try {
    return sanitise(ASSET_DEFS, { ...defaultsOf(ASSET_DEFS), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Assumptions>) });
  } catch {
    return defaultsOf(ASSET_DEFS);
  }
}

/**
 * Home assets by group: value curves, and when things will need replacing and
 * roughly what that costs. `shown` is the filtered list (so a room or search
 * narrows it); groups can be switched off (default from setting asset_skip_groups).
 */
export function AssetGroups({ list, endedList, skip, fmt, today }: { list: Asset[]; endedList: EndedItem[]; skip: Set<string>; fmt: Fmt; today: Date }) {
  const [x, setX] = useState<Assumptions>(loadSaved);
  const [picks, setPicks] = useState<Picks>(loadPicks);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(x));
      localStorage.setItem(PICK_KEY, JSON.stringify(picks));
    } catch {
      /* private mode: nothing saved */
    }
  }, [x, picks]);
  const byRoom = picks.by === 'room';
  const shown = useMemo(() => (byRoom ? list.map((a) => ({ ...a, group: a.room || 'No room' })) : list), [list, byRoom]);
  const ended = useMemo(() => (byRoom ? endedList.map((e) => ({ ...e, group: e.room || 'No room' })) : endedList), [endedList, byRoom]);
  const off = useMemo(() => new Set(byRoom ? picks.offRooms : picks.off ?? [...skip]), [byRoom, picks.offRooms, picks.off, skip]);
  const allGroups = useMemo(() => [...new Set(shown.map((a) => a.group))].sort((a, b) => a.localeCompare(b)), [shown]);
  const items = useMemo(() => shown.filter((a) => !off.has(a.group.toLowerCase())), [shown, off]);
  const toggle = (g: string) => {
    const next = new Set(off);
    if (next.has(g.toLowerCase())) next.delete(g.toLowerCase());
    else next.add(g.toLowerCase());
    setPicks(byRoom ? { ...picks, offRooms: [...next] } : { ...picks, off: [...next] });
  };
  const thisYear = today.getUTCFullYear();
  const oldest = firstYear(shown, today);
  const set = (k: string, v: number) => setX((old) => sanitise(ASSET_DEFS, { ...old, [k]: v }));
  const groups = useMemo(() => groupSummaries(items, x, today, ended), [items, x, today, ended]);
  const curve = useMemo(() => valueCurves(items, x, today, 5, picks.from || undefined), [items, x, today, picks.from]);
  const reps = useMemo(() => replacements(items, x, today), [items, x, today]);
  const byYear = useMemo(() => replacementsByYear(reps, x, today), [reps, x, today]);
  const [open, setOpen] = useState('');
  if (!shown.length) return null;
  if (!items.length) {
    return (
      <section className="card">
        <h2>Groups: value and replacing</h2>
        <div className="select">
          <span>Group by</span>
          <div className="segmented" role="group" aria-label="Group by">
            <button aria-pressed={!byRoom} onClick={() => setPicks({ ...picks, by: 'kind' })}>Kind of thing</button>
            <button aria-pressed={byRoom} onClick={() => setPicks({ ...picks, by: 'room' })}>Room</button>
          </div>
        </div>
        <div className="chips" role="group" aria-label="Groups counted">
          {allGroups.map((g) => (
            <label key={g} className="chip"><input type="checkbox" checked={false} onChange={() => toggle(g)} /> {g}</label>
          ))}
        </div>
        <p className="muted">Tick a group to see its value and replacements.</p>
      </section>
    );
  }

  const money = (v: number) => (Number.isFinite(v) && v !== 0 ? fmt.money(v) : '–');
  const setAside = groups.reduce((s, g) => s + g.setAside, 0);
  const fund = sinkingFund(byYear, setAside);
  const ahead = byYear.reduce((s, y) => s + y.cost, 0);
  const unpriced = groups.reduce((s, g) => s + g.unpriced, 0);
  const guessed = items.filter((a) => a.lifeGuessed).length;
  const undated = items.filter((a) => !Number.isFinite(a.age)).length;
  const yr = (t: number) => (t <= 0 ? 'now' : t < 1 ? 'within a year' : `in ${t.toFixed(1)} y`);
  const colour = (i: number) => CATEGORY_COLOURS[i % CATEGORY_COLOURS.length];
  const years = x.years;

  return (
    <>
      <section className="card">
        <h2>Groups: value and replacing</h2>
        <p className="muted small">
          Related things grouped together (kitchen appliances, computers, furniture…), from a Category column if your list has one, else from the item's name, then its room. Or group by room alone.
          Untick groups that don't lose value or that you won't replace.
        </p>
        <div className="select">
          <span>Group by</span>
          <div className="segmented" role="group" aria-label="Group by">
            <button aria-pressed={!byRoom} onClick={() => setPicks({ ...picks, by: 'kind' })}>Kind of thing</button>
            <button aria-pressed={byRoom} onClick={() => setPicks({ ...picks, by: 'room' })}>Room</button>
          </div>
        </div>
        <div className="chips" role="group" aria-label="Groups counted">
          {allGroups.map((g) => (
            <label key={g} className={`chip${off.has(g.toLowerCase()) ? '' : ' on'}`}>
              <input type="checkbox" checked={!off.has(g.toLowerCase())} onChange={() => toggle(g)} /> {g}
            </label>
          ))}
        </div>
        <AssumptionControls defs={ASSET_DEFS} values={x} onChange={set} />
        <label className="select">
          <span>Chart starts</span>
          <select value={picks.from || ''} onChange={(e) => setPicks({ ...picks, from: Number(e.target.value) || 0 })}>
            <option value="">First purchase ({Math.max(oldest, thisYear - 15)})</option>
            {Array.from({ length: thisYear - oldest + 1 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <Table
          head={['Group', 'Items', 'Value now', 'Loses next year', 'To replace all', 'Set aside a year', 'Next 5 years', 'Next to replace']}
          rows={[
            ...groups.map((g) => ({
              key: g.group,
              cells: [
                <button key="g" className="link-btn" onClick={() => setOpen(open === g.group ? '' : g.group)} aria-expanded={open === g.group}>
                  {g.group}
                  {g.lasted && <><br /><span className="muted small">past ones lasted {g.lasted.years.toFixed(1)} y ({g.lasted.count})</span></>}
                </button>,
                String(g.count), money(g.value), money(g.lossYear), money(g.replaceAll), money(g.setAside), money(g.soon),
                g.next ? <span key="n">{g.next.item.item}<br /><span className="muted small">{yr(g.next.t)}{Number.isFinite(g.next.cost) ? ` · ${fmt.money(g.next.cost)}` : ''}</span></span> : '–',
              ],
              tones: [undefined, undefined, undefined, undefined, undefined, undefined, g.soon > 0 ? 'bad' : undefined, g.next?.overdue ? 'bad' : undefined],
            })),
            {
              key: 'all',
              bold: true,
              cells: ['All groups', String(items.length), money(groups.reduce((s, g) => s + g.value, 0)), money(groups.reduce((s, g) => s + g.lossYear, 0)),
                money(groups.reduce((s, g) => s + g.replaceAll, 0)), money(setAside), money(groups.reduce((s, g) => s + g.soon, 0)), ''],
            },
          ]}
        />
        {open && <GroupItems items={items.filter((a) => a.group === open)} x={x} fmt={fmt} />}
        <p className="muted small">
          Tap a group to see its items. Set aside a year spreads today's cost to replace each thing over its life. Next 5 years adds the replacements due by then at the price rise above.
          {unpriced > 0 && ` ${unpriced} item${unpriced === 1 ? ' has' : 's have'} no price or amount paid, so ${unpriced === 1 ? 'it isn\'t' : 'they aren\'t'} counted in the costs.`}
          {guessed > 0 && ` ${guessed} item${guessed === 1 ? ' has' : 's have'} no expected life in the sheet, so ${guessed === 1 ? 'its' : 'their'} group's usual life is used.`}
          {undated > 0 && ` ${undated} item${undated === 1 ? ' has' : 's have'} no purchase date, so nobody can tell when ${undated === 1 ? 'it needs' : 'they need'} replacing. Only the cost to replace all and what to set aside a year count ${undated === 1 ? 'it' : 'them'}.`}
        </p>
      </section>

      <section className="card">
        <h2>Value over time</h2>
        <LineChart
          label="Value of things owned by group, by year"
          dates={curve.year.map(String)}
          xEvery={curve.t.length > 16 ? 5 : 2}
          futureFrom={curve.now}
          defaultAt={curve.now}
          fmtY={fmt.short}
          lines={[
            { key: 'total', label: 'All', values: curve.total, colour: 'var(--text)', bold: true },
            ...curve.lines.map((l, i) => ({ key: l.group, label: l.group, values: l.values, colour: colour(i) })),
          ]}
        />
        <p className="muted small">
          What the things you have now are worth each year, from what you paid. Dashed is ahead.
          {x.replace ? ' Each thing is replaced at the end of its life at today\'s price plus the yearly rise, and the new one then loses value too.' : ' Nothing is replaced, so the lines fall to nothing.'}
          {' '}Bought before the chart starts counts from the first year shown.
        </p>
      </section>

      <section className="card">
        <h2>Replacing things</h2>
        <p>
          About {fmt.money(ahead)} over the next {years} years ({fmt.money(ahead / (years + 1))} a year on average), against {fmt.money(setAside)} a year if you set money aside as things wear.
        </p>
        <LineChart
          label="Running total of replacement costs against setting money aside"
          dates={byYear.map((y) => String(y.year))}
          xEvery={years > 12 ? 5 : 2}
          fmtY={fmt.short}
          lines={[
            { key: 'spent', label: 'Replacing (running total)', values: fund.spent, colour: CATEGORY_COLOURS[4], bold: true },
            { key: 'saved', label: 'Set aside (running total)', values: fund.saved, colour: CATEGORY_COLOURS[2], dashed: true },
          ]}
        />
        <Table
          head={['Year', 'Things', 'Cost']}
          text={[1]}
          rows={byYear.filter((y) => y.count).map((y) => ({
            key: String(y.year),
            cells: [
              String(y.year),
              <span key="i" className="small">{reps.filter((r) => r.year === y.year).map((r) => `${r.item.item}${r.overdue ? ' (overdue)' : r.repeat ? ' (again)' : ''}`).join(', ')}</span>,
              money(y.cost) + (y.unpriced ? ` + ${y.unpriced} unpriced` : ''),
            ],
            tones: [undefined, undefined, y.year === byYear[0].year && y.cost > 0 ? 'bad' : undefined],
          }))}
        />
        <p className="muted small">Things already past their life count as due this year. Costs use Replacement Cost, else Market Price, else what you paid, rising each year by the rate above. Change a group's usual life with the <code>asset_life</code> setting.</p>
      </section>
    </>
  );
}

function GroupItems({ items, x, fmt }: { items: Asset[]; x: Assumptions; fmt: Fmt }) {
  const life = (a: Asset) => a.life * x.lifeScale;
  const money = (v: number) => (Number.isFinite(v) && v !== 0 ? fmt.money(v) : '–');
  const years = (n: number) => (Number.isFinite(n) ? `${n.toFixed(1)} y` : '–');
  const left = (a: Asset) => (Number.isFinite(a.age) ? life(a) - a.age : Infinity);
  return (
    <Table
      head={['Item', 'Age', 'Life', 'Left', 'Paid', 'Value now', 'Loses a year', 'Replace then']}
      rows={[...items].sort((a, b) => (left(a) === left(b) ? 0 : left(a) - left(b))).map((a, i) => ({
        key: `${a.item}-${i}`,
        cells: [
          <span key="n">{a.item}{a.brand && <span className="muted small"> {a.brand}</span>}{a.room && <><br /><span className="muted small">{a.room}</span></>}</span>,
          years(a.age),
          `${life(a).toFixed(life(a) % 1 ? 1 : 0)} y${a.lifeGuessed ? '*' : ''}`,
          years(life(a) - a.age),
          Number.isFinite(a.paid) ? fmt.money(a.paid) : '–',
          money(itemValueAt(a, 0, x)),
          money(itemValueAt(a, 0, x) - itemValueAt(a, 1, { ...x, replace: 0 })),
          money(costNow(a) * (1 + x.priceRise) ** Math.max(0, life(a) - a.age)),
        ],
        tones: [undefined, undefined, undefined, life(a) - a.age < 0 ? 'bad' : undefined],
      }))}
    />
  );
}
