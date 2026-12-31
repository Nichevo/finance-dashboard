/** The graphs beside the tables. They are drawn by the finance app's own graph, so that both look the same, and nothing about them can be set. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LineChart, type ChartMarker, type Line } from '../../../src/components/LineChart';
import { MonthBars } from '../../../src/components/MonthBars';
import type { OnTrack } from '../../../src/model/onTrack';
import type { Book } from '../model/book';
import { dateLabel, monthLabel, monthShort } from '../model/dates';
import type { Figures } from '../model/figures';
import { onTrackIn, planFor, type AppPart } from '../model/forApp';
import { historyOf, returnedOver, type Split } from '../model/holdingGraphs';
import type { Holding, Worths } from '../model/holdings';
import { besidePlan, leftOver, planByAge, planIn, runningTotal, runsOut, SHARES_FROM, SHARES_TO, sharesOf, type PlanPlace } from '../model/graphs';
import { beforeChanges } from '../model/before';
import type { PlanReset } from '../model/resets';
import { milestonesOf, paidOff, type Milestone } from '../model/milestones';
import { furthestOff, pastForecasts } from '../model/pastForecasts';
import type { Calc } from '../model/sheetCalc';
import { calcOf, sheetTime } from '../model/tabCalc';
import type { Tab } from '../model/tabs';
import { dollars, percent, plural, short } from './format';
import type { Tick } from './TableTools';
import { readOver, useSaved } from './tableView';

/** Whether they are shown, which goes for all of the screens. */
export function useGraphs(): { isOn: boolean; hide: () => void; tick: Tick } {
  const [{ isOn }, set] = useSaved('graphs', readOver({ isOn: true }));
  return { isOn, hide: () => set({ isOn: false }), tick: { name: 'Graphs', hint: 'Beside the table, when the window is wide enough', isWide: true, isOn, onTurn: (on) => set({ isOn: on }) } };
}

/** How long nobody has typed before the slower graphs follow, in milliseconds. */
const PAUSE = 400;

/** The book as it is once the typing stops, for what takes a moment to work out. Null at first, so that the table is there before its graphs. */
export function useSettled(book: Book): Book | null {
  const [settled, set] = useState<Book | null>(null);
  const pause = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      pause.current = PAUSE;
      set(book);
    }, pause.current);
    return () => clearTimeout(timer);
  }, [book]);
  return settled;
}

/** A table with its graphs to the right of it. With `onHide` they can be put away there too. */
export const Beside = ({ graphs, name = 'Graphs', onHide, children }: { graphs?: ReactNode; name?: string; onHide?: () => void; children: ReactNode }) => (
  <div className="with-graphs">
    {children}
    {graphs && (
      <aside className="graphs" aria-label={name}>
        {onHide && (
          <button className="link small hide" title="More room for the table. The tick for Graphs, at the top, brings them back." onClick={onHide}>
            Hide graphs <span aria-hidden="true">›</span>
          </button>
        )}
        {graphs}
      </aside>
    )}
  </div>
);

interface Props {
  title: string;
  /** The same in words. */
  says: ReactNode;
  dates: string[];
  lines: (Line | false | undefined)[];
  height?: number;
  xEvery?: number;
  xTick?: (x: string) => string;
  xFormat: (x: string) => string;
  zero?: number;
  futureFrom?: number;
  /** How its figures are written, when they aren't money. */
  fmtY?: (n: number) => string;
  /** Where the figures below it are for, when nobody points at it. */
  at: number;
  /** What there is to choose about it. */
  children?: ReactNode;
  /** Something has changed since, and what comes of that isn't there yet. */
  isOld?: boolean;
  /** What matters at some of its points, by number. */
  markers?: ChartMarker[];
}

export const Graph = ({ title, says, lines, height = 165, at, children, isOld, ...how }: Props) => (
  <section className={isOld ? 'card graph old' : 'card graph'} aria-busy={isOld}>
    <h2>{title}</h2>
    <p>{says}</p>
    <LineChart fmtY={short} {...how} label={title} lines={lines.filter((l) => !!l)} height={height} defaultAt={at} />
    {children}
  </section>
);

export const Tone = ({ good, children }: { good?: boolean; children: ReactNode }) => <strong className={good === undefined ? undefined : good ? 'good' : 'bad'}>{children}</strong>;

/** The year that someone is in against its budget, and what is left over by month. */
export function PlanningGraphs({ book, figures, column, when, share }: { book: Book; figures: Figures; column: string; when: string; share?: string }) {
  const year = (when || figures.over).slice(0, 4);
  const run = useMemo(() => runningTotal(book, figures, column, year), [book, figures, column, year]);
  const left = useMemo(() => leftOver(book, figures), [book, figures]);
  const shares = <SharesGraph book={book} figures={figures} when={when} about={share} />;
  return (
    <>
      {share && shares}
      <ForecastGraph book={book} figures={figures} column={column} year={year} when={when} />
      {run && <RunningGraph run={run} when={when} />}
      {left && (
        <Graph
          title={`${left.name} by month`}
          says={
            left.low ? (
              <>
                Lowest ahead: <strong className={left.low.n < -0.5 ? 'bad' : undefined}>{dollars(left.low.n)}</strong> in {monthLabel(left.low.month)}. {left.below ? `${plural(left.below, 'month')} ahead ${left.below === 1 ? 'is' : 'are'} below zero.` : 'No month falls below zero.'}
              </>
            ) : (
              'There are no forecasts yet.'
            )
          }
          dates={left.months}
          lines={[{ key: 'left', label: left.name, values: left.values, colour: 'var(--accent)', bold: true }]}
          xFormat={monthLabel}
          zero={0}
          futureFrom={left.over}
          at={left.months.includes(when) ? left.months.indexOf(when) : left.over}
        />
      )}
      {!share && shares}
    </>
  );
}

/** Spending and what is put away as a percentage of income: a thin line for each month by itself, and a thick one over more months. */
function SharesGraph({ book, figures, when, about }: { book: Book; figures: Figures; when: string; about?: string }) {
  const its = useMemo(() => sharesOf(book, figures, about), [book, figures, about]);
  if (!its) return null;
  const { months, over, lines, isCut } = its;
  const at = months.includes(when) ? months.indexOf(when) : over;
  const names = [...new Set(lines.map((l) => l.key))];
  const now = lines.filter((l) => l.over === 1 && Number.isFinite(l.values[at]));
  const longer = lines.find((l) => l.over > 1)?.over;
  return (
    <Graph
      title="Percentage of income"
      says={
        <>
          {now.length === 0 && `No income to compare with in ${monthLabel(months[at])}`}
          {now.map((l, i) => (
            <span key={l.key}>
              {i > 0 && ', '}
              {l.name} <strong>{percent(l.values[at])}</strong>
            </span>
          ))}
          {now.length > 0 && ` in ${monthLabel(months[at])}`}. {longer ? 'Thin lines are each month by itself, thick ones go over more months.' : ''}
          {isCut && ` Anything above ${SHARES_TO * 100}% or below ${percent(SHARES_FROM).replace('.0', '')} is drawn at that edge.`}
        </>
      }
      dates={months}
      lines={lines.map((l) => ({
        key: `${l.key} ${l.over}`,
        label: `${l.name}, ${l.over > 1 ? `${l.over} months` : 'month'}`,
        values: l.values.map((n) => Math.min(SHARES_TO, Math.max(SHARES_FROM, n))),
        says: l.values,
        colour: names.indexOf(l.key) ? 'var(--want)' : 'var(--accent)',
        bold: l.over > 1,
      }))}
      fmtY={percent}
      xFormat={monthLabel}
      zero={0}
      futureFrom={over}
      at={at}
    />
  );
}

/** What the plan had said about the months that are over, beside what they came to. */
function ForecastGraph({ book, figures, column, year, when }: { book: Book; figures: Figures; column: string; year: string; when: string }) {
  const its = useMemo(() => pastForecasts(book, figures, column, year), [book, figures, column, year]);
  const off = useMemo(() => (its ? furthestOff(book, figures, its.year) : []), [book, figures, its]);
  if (!its) return null;
  const { name, months, said, came, isIn, all } = its;
  const more = all.came - all.said;
  const by = all.said ? Math.abs(more / all.said) : Infinity;
  const over = <Tone good={more > 0 === isIn}>{by < 10 ? percent(by) : dollars(Math.abs(more))} {more > 0 ? 'more' : 'less'}</Tone>;
  const isSame = Math.abs(more) < 0.5;
  return (
    <section className="card graph">
      <h2>How good were my forecasts?</h2>
      <p>
        {all.months === 1 ? (
          <>
            {name} came to {isSame ? 'what was planned' : <>{over} than planned</>} in {monthLabel(months[said.findIndex(Number.isFinite)])}. The tool keeps every forecast from then on.
          </>
        ) : (
          <>
            {name} came to more than planned in <strong>{all.more} of {all.months} months</strong>, and to {isSame ? 'the same' : over} over {all.months === 12 ? 'the year' : 'all of them'}.
          </>
        )}
      </p>
      <MonthBars months={months} values={came} lines={said} names={['Came to', 'Planned']} fmt={short} xFormat={monthLabel} label={`${name}, what it came to and what was planned`} defaultAt={Number.isFinite(came[months.indexOf(when)]) ? months.indexOf(when) : came.findLastIndex(Number.isFinite)} />
      {off.length > 0 && (
        <p>
          <strong>Furthest off in {its.year}:</strong>{' '}
          {off.map((o, i) => (
            <span key={o.key}>
              {i > 0 && ', '}
              {o.name} <Tone good={o.by > 0 === o.isIn}>{dollars(Math.abs(o.by))} {o.by > 0 ? 'over' : 'under'}</Tone>
            </span>
          ))}
          .
        </p>
      )}
    </section>
  );
}

function RunningGraph({ run, when }: { run: NonNullable<ReturnType<typeof runningTotal>>; when: string }) {
  const { months, sums, over, budget, before, is, year } = run;
  const more = budget === undefined ? 0 : run.total - budget;
  const each = (total: number) => months.map((m) => (total * Number(m.slice(5))) / 12);
  const last = (over || months.length) - 1;
  return (
    <Graph
      title={`${run.name} in ${year}`}
      says={
        <>
          <strong>{dollars(run.total)}</strong> for the year
          {budget === undefined ? ', and no budget for it' : Math.abs(more) < 0.5 ? ', the same as its budget' : <>, <Tone good={is === 'other' ? undefined : more > 0 === (is === 'in')}>{dollars(Math.abs(more))} {more > 0 ? 'over' : 'under'}</Tone> the budget of {dollars(budget)}</>}.
        </>
      }
      dates={months}
      lines={[
        over > 0 && { key: 'so far', label: is === 'spent' ? 'Spent' : 'So far', values: sums.map((n, i) => (i < over ? n : NaN)), colour: 'var(--accent)', bold: true },
        over < months.length && { key: 'ahead', label: 'Forecast', values: sums.map((n, i) => (i >= over - 1 ? n : NaN)), colour: 'var(--accent)', dashed: true, bold: !over },
        budget !== undefined && { key: 'budget', label: 'Budget', values: each(budget), colour: 'var(--muted)', dashed: true },
        before !== undefined && { key: 'before', label: String(Number(year) - 1), values: each(before), colour: 'var(--want)', dashed: true },
      ]}
      xEvery={2}
      xTick={(m) => monthShort(m).slice(0, 3)}
      xFormat={(m) => `To ${monthLabel(m)}`}
      at={months.includes(when) ? months.indexOf(when) : last}
    />
  );
}

/** What the finance app has as "On track?": the investments this year against the plan by age. Null when there is no such plan, and undefined for as long as that isn't known. */
export function useOnTrack(book: Book, part: AppPart | null, clock: () => Date, isOn: boolean): OnTrack | null | undefined {
  const seen = useSettled(book);
  const hasPlan = !!part?.sheet.datasets.plan?.length;
  return useMemo(() => (!hasPlan ? null : isOn && seen ? onTrackIn(seen, part, clock()) : undefined), [seen, part, hasPlan, isOn, clock]);
}

export function OnTrackGraph({ track: t }: { track: OnTrack | undefined }) {
  // Its place is there from the start, so that the table doesn't jump.
  if (!t) return <section className="card graph" />;
  const monthAt = (m: string) => `${t.year}-${m.padStart(2, '0')}`;
  const [isClose, isAhead] = [Math.abs(t.gap) < Math.abs(t.expected) * 0.01, t.gap >= 0];
  return (
    <Graph
      title="On track?"
      says={
        <>
          Your investments are {isClose ? <Tone good>right on plan</Tone> : <Tone good={isAhead}>{short(Math.abs(t.gap))} {isAhead ? 'ahead of' : 'behind'}</Tone>}
          {isClose ? '' : ' the plan'}{t.kept && ` of ${dateLabel(t.kept)}`} in {monthLabel(monthAt(String(t.month)))}: {short(t.actual)} against {short(t.expected)}.
        </>
      }
      dates={t.points.map((p) => String(p.month))}
      lines={[
        { key: 'actual', label: 'Actual', values: t.points.map((p) => p.actual ?? NaN), colour: 'var(--accent)', bold: true },
        { key: 'plan', label: 'Plan', values: t.points.map((p) => p.plan ?? NaN), colour: 'var(--want)', dashed: true },
      ]}
      xEvery={3}
      xTick={(m) => (m === '0' ? 'Start' : monthShort(monthAt(m)).slice(0, 3))}
      xFormat={(m) => (m === '0' ? `Start of ${t.year}` : `End of ${monthLabel(monthAt(m))}`)}
      at={t.month}
    />
  );
}

interface HoldingsProps {
  book: Book;
  w: Worths;
  /** The month that someone is in. */
  when: string;
}

/** The place of a month in a list of them, or of the last one before it. */
const placeOf = (months: string[], when: string) => {
  const i = when < months[0] ? -1 : months.findLastIndex((m) => m <= when);
  return i < 0 ? months.length - 1 : i;
};

/** What the investments returned over the twelve months up to each month, and the one that someone is in beside that. */
export function ReturnGraph({ book, w, when, one }: HoldingsProps & { one?: Holding }) {
  const its = useMemo(() => returnedOver(book, w, one), [book, w, one]);
  if (!its) return null;
  const { months, all, soFar } = its;
  const now = all.findLast(Number.isFinite)!;
  return (
    <Graph
      title="Return over 12 months"
      says={
        <>
          Your investments returned <Tone good={now >= 0}>{percent(now)}</Tone> in the 12 months up to {monthLabel(months[all.lastIndexOf(now)])}
          {soFar && <>, and <strong>{percent(soFar.rate)}</strong> a year since {monthLabel(soFar.since.slice(0, 7))}</>}.
        </>
      }
      dates={months}
      lines={[
        { key: 'all', label: 'All investments', values: all, colour: 'var(--accent)', bold: true },
        its.one && { key: 'one', label: its.one.name, values: its.one.values, colour: 'var(--want)' },
      ]}
      fmtY={percent}
      zero={0}
      xFormat={(m) => `Up to ${monthLabel(m)}`}
      at={placeOf(months, when)}
    />
  );
}

/** The kinds have the colours of their blocks in the table. */
const KIND_COLOURS: Record<string, string> = { investments: '#257de0', accounts: '#00a08a', owed: '#d8433f' };
/** In this order, any two that stand beside each other can be told apart, also by someone who is colour blind. */
const PART_COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const SPLITS: Record<Split, string> = { all: 'Everything', own: 'What you own', owe: 'What you owe' };

/** What you own and owe over the years, together or each thing by itself. */
export function HistoryGraph({ book, w, when }: HoldingsProps) {
  const [split, choose] = useState<Split>('all');
  const its = useMemo(() => historyOf(book, w, split) ?? historyOf(book, w, 'all'), [book, w, split]);
  if (!its) return null;
  const { months, parts, total } = its;
  const [first, last] = [total[0], total[total.length - 1]];
  const since = monthLabel(months[0]);
  return (
    <Graph
      title={split === 'all' ? 'What you own and owe' : SPLITS[split]}
      says={
        split === 'all' ? (
          <>
            Your wealth went from {short(first)} in {since} to <strong>{short(last)}</strong>, <Tone good={last >= first}>{short(Math.abs(last - first))} {last >= first ? 'more' : 'less'}</Tone>.
          </>
        ) : (
          <>
            {split === 'own' ? 'Together' : 'You owe'} <strong>{short(Math.abs(last))}</strong>{split === 'own' ? ' now' : ''}. In {since} it was {short(Math.abs(first))}.
          </>
        )
      }
      dates={months}
      lines={[
        ...parts.map((p, i) => ({ key: p.key, label: p.name, values: p.to, from: p.from, says: p.values, colour: split === 'all' ? KIND_COLOURS[p.key] : PART_COLOURS[i] })),
        split === 'all' ? { key: 'wealth', label: 'Wealth', values: total, colour: 'var(--text)', bold: true } : { key: 'total', label: 'Together', values: total, colour: 'var(--text)' },
      ]}
      height={210}
      zero={0}
      xFormat={monthLabel}
      at={placeOf(months, when)}
    >
      <label className="beside">
        Show
        <select value={split} onChange={(e) => choose(e.target.value as Split)}>
          {(Object.keys(SPLITS) as Split[]).map((s) => (
            <option key={s} value={s}>
              {s === 'all' ? SPLITS[s] : `${SPLITS[s]}, each by itself`}
            </option>
          ))}
        </select>
      </label>
    </Graph>
  );
}

interface AgeProps {
  book: Book;
  tab: Tab;
  place: PlanPlace;
  /** What the app's settings call the columns of a plan by age. */
  headers: Record<string, string>;
  /** The plan as it was each time that it was reset, when it is the one in this tab. */
  resets: PlanReset[];
  calc: Calc;
  /** The cell that someone is in. */
  at: { row: number; col: number };
  clock: () => Date;
  /** The plan itself, when this is one that someone is trying out. */
  itself?: { tab: Tab; calc: Calc };
  /** Set for the plan that counts: its milestones are marked. */
  marked?: Marked;
}

export interface Marked {
  part: AppPart;
  /** The age to stop at, when a cell above the plan has it. */
  stopAt?: number;
  /** Someone wants to say when this loan ends. */
  onLoan: (key: string) => void;
}

/** Another plan to put beside it. */
interface Other {
  id: string;
  name: string;
  /** Such as "In the plan of 25 December 2026". */
  where: string;
  values: () => number[] | undefined;
}

const NOTHING = 'nothing';

/** The milestones of a plan by age. What the loans and the rest of the plan say follows once the typing stops. */
function useMilestones(seen: Book | null, plan: { ages: number[]; years?: number[]; now: number[] } | null, marked: Marked | undefined, clock: () => Date): Milestone[] {
  const part = marked?.part;
  const its = useMemo(() => (seen && part ? { plan: planFor(seen, part, clock())?.plan ?? null, loans: paidOff(seen) } : null), [seen, part, clock]);
  const stopAt = marked?.stopAt;
  return useMemo(() => (its && plan ? milestonesOf({ ages: plan.ages, years: plan.years, worth: plan.now, thisYear: clock().getFullYear(), ...its, stopAt }) : []), [its, plan, stopAt, clock]);
}

/** What everything is worth by age, beside what it was before the changes that were made here, or another plan. */
export function AgeGraph({ book, tab, place, headers, resets, calc, at, clock, itself, marked }: AgeProps) {
  const [chosen, choose] = useState<string | null>(null);
  const seen = useSettled(book);
  const before = useMemo(() => {
    const b = seen && beforeChanges(seen);
    return b && calcOf(b, sheetTime(clock()));
  }, [seen, clock]);
  const elsewhere = useMemo(() => book.tabs.flatMap((t) => {
    const its = t.name === tab.name ? null : planIn(t, headers);
    return its ? its.worth.map(({ col, name }) => ({ t, its, col, name: name ? `${t.name}: ${name}` : t.name })) : [];
  }), [book.tabs, tab.name, headers]);
  const { row, col } = at;
  const plan = useMemo(() => planByAge(tab, place, calc, before, { row, col }, clock().getFullYear()), [tab, place, calc, before, row, col, clock]);
  const milestones = useMilestones(seen, plan, marked, clock);
  if (!plan) return null;
  const { ages, now: worth, was } = plan;
  const others: Other[] = [
    ...(itself ? [{ id: 'itself', name: 'Your plan', where: 'In your plan', values: () => { const its = planByAge(itself.tab, place, itself.calc, null, { row, col }, clock().getFullYear()); return its ? besidePlan(plan, its) : undefined; } }] : []),
    ...[...resets].reverse().map((r): Other => ({ id: r.on, name: `The plan of ${dateLabel(r.on)}`, where: `In the plan of ${dateLabel(r.on)}`, values: () => ages.map((age) => r.path.find((p) => p[0] === age)?.[1] ?? NaN) })),
    ...(was ? [{ id: 'before', name: 'Before your changes', where: 'Before your changes', values: () => was }] : []),
    ...elsewhere.map(({ t, its, col, name }): Other => ({
      id: `${t.name}!${col}`,
      name,
      where: `In ${name}`,
      values: () => {
        const theirs = planByAge(t, its, calc, null, { row: 0, col }, clock().getFullYear());
        return theirs ? besidePlan(plan, theirs) : undefined;
      },
    })),
  ];
  const usual = itself ? 'itself' : resets.at(-1)?.on ?? (was ? 'before' : NOTHING);
  const other = chosen === NOTHING ? undefined : (others.find((o) => o.id === chosen) ?? others.find((o) => o.id === usual));
  const beside = other?.values();
  const isThere = !!beside?.some(Number.isFinite);
  const gone = runsOut(ages, worth);
  /** The other one is there now as well. */
  const isNow = other?.id === 'itself';
  const went = isThere ? runsOut(ages, beside!) : null;
  const last = (values: number[]) => ages[values.findLastIndex(Number.isFinite)];
  return (
    <Graph
      title="Investments over the years"
      says={
        <>
          {plan.name && `${plan.name}: `}
          {plan.name ? 'the' : 'The'} money <Tone good={gone === null}>{gone === null ? `lasts past ${last(worth)}` : `runs out at ${gone}`}</Tone>
          {isThere ? ` now. ${other!.where} it ${went === null ? `${isNow ? 'lasts' : 'lasted'} past ${last(beside!)}` : `${isNow ? 'runs' : 'ran'} out at ${went}`}.` : '.'}
        </>
      }
      dates={ages.map(String)}
      lines={[
        { key: 'now', label: itself ? 'Tried' : isThere ? 'Now' : 'Investments', values: worth, colour: 'var(--accent)', bold: true },
        isThere && { key: 'was', label: other!.name, values: beside!, colour: 'var(--want)', dashed: true },
      ]}
      height={230}
      zero={0}
      xEvery={ages.length > 25 ? 10 : 5}
      xFormat={(age) => `Age ${age}`}
      at={plan.at < 0 ? ages.length - 1 : plan.at}
      markers={milestones.map((m, i) => ({ i: ages.indexOf(m.age), n: i + 1, text: m.name, ...(m.isBad ? { tone: 'bad' as const } : {}) }))}
    >
      {milestones.length > 0 && (
        <ol className="milestones">
          {milestones.map((m, i) => (
            <li key={m.id}>
              <b className={m.isBad ? 'bad' : undefined}>{i + 1}</b>
              {m.loan ? (
                <button className="link" title="Say when it ends" onClick={() => marked!.onLoan(m.loan!)}>
                  {m.name}
                </button>
              ) : (
                <span>{m.name}</span>
              )}
              <span className="muted">
                {m.isAbout ? 'around' : 'at'} {m.age}
              </span>
            </li>
          ))}
        </ol>
      )}
      {others.length > 0 && (
        <label className="beside">
          Beside it
          <select value={other?.id ?? NOTHING} onChange={(e) => choose(e.target.value)}>
            <option value={NOTHING}>Nothing</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Graph>
  );
}
