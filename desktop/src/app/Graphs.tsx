/** The graphs beside the tables. They are drawn by the finance app's own graph, so that both look the same, and nothing about them can be set. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LineChart, type Line } from '../../../src/components/LineChart';
import type { OnTrack } from '../../../src/model/onTrack';
import type { Book } from '../model/book';
import { monthLabel, monthShort } from '../model/dates';
import type { Figures } from '../model/figures';
import { onTrackIn, type AppPart } from '../model/forApp';
import { leftOver, planByAge, runningTotal, runsOut, type PlanPlace } from '../model/graphs';
import { beforeChanges } from '../model/before';
import type { Calc } from '../model/sheetCalc';
import { calcOf, sheetTime } from '../model/tabCalc';
import type { Tab } from '../model/tabs';
import { dollars, plural, short } from './format';
import type { Tick } from './TableTools';
import { readOver, useSaved } from './tableView';

/** Whether they are shown, which goes for all of the screens. */
export function useGraphs(): { isOn: boolean; tick: Tick } {
  const [{ isOn }, set] = useSaved('graphs', readOver({ isOn: true }));
  return { isOn, tick: { name: 'Graphs', hint: 'Beside the table, when the window is wide enough', isWide: true, isOn, onTurn: (on) => set({ isOn: on }) } };
}

/** How long nobody has typed before the slower graphs follow, in milliseconds. */
const PAUSE = 400;

/** The book as it is once the typing stops, for what takes a moment to work out. Null at first, so that the table is there before its graphs. */
function useSettled(book: Book): Book | null {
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

/** A table with its graphs to the right of it. */
export const Beside = ({ graphs, children }: { graphs?: ReactNode; children: ReactNode }) => (
  <div className="with-graphs">
    {children}
    {graphs && (
      <aside className="graphs" aria-label="Graphs">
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
  /** Where the figures below it are for, when nobody points at it. */
  at: number;
}

const Graph = ({ title, says, lines, height = 165, at, ...how }: Props) => (
  <section className="card graph">
    <h2>{title}</h2>
    <p>{says}</p>
    <LineChart {...how} label={title} lines={lines.filter((l) => !!l)} height={height} defaultAt={at} fmtY={short} />
  </section>
);

const Tone = ({ good, children }: { good?: boolean; children: ReactNode }) => <strong className={good === undefined ? undefined : good ? 'good' : 'bad'}>{children}</strong>;

/** The year that someone is in against its budget, and what is left over by month. */
export function PlanningGraphs({ book, figures, column, when }: { book: Book; figures: Figures; column: string; when: string }) {
  const year = (when || figures.over).slice(0, 4);
  const run = useMemo(() => runningTotal(book, figures, column, year), [book, figures, column, year]);
  const left = useMemo(() => leftOver(book, figures), [book, figures]);
  return (
    <>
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
    </>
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
          {isClose ? '' : ' the plan'} in {monthLabel(monthAt(String(t.month)))}: {short(t.actual)} against {short(t.expected)}.
        </>
      }
      dates={t.points.map((p) => String(p.month))}
      lines={[
        { key: 'actual', label: 'Actual', values: t.points.map((p) => p.actual ?? NaN), colour: 'var(--accent)', bold: true },
        { key: 'plan', label: 'Plan', values: t.points.map((p) => p.plan), colour: 'var(--want)', dashed: true },
      ]}
      xEvery={3}
      xTick={(m) => (m === '0' ? 'Start' : monthShort(monthAt(m)).slice(0, 3))}
      xFormat={(m) => (m === '0' ? `Start of ${t.year}` : `End of ${monthLabel(monthAt(m))}`)}
      at={t.month}
    />
  );
}

interface AgeProps {
  book: Book;
  tab: Tab;
  place: PlanPlace;
  calc: Calc;
  /** The cell that someone is in. */
  at: { row: number; col: number };
  clock: () => Date;
}

/** What everything is worth by age, with the changes that were made here and before them. */
export function AgeGraph({ book, tab, place, calc, at, clock }: AgeProps) {
  const seen = useSettled(book);
  const before = useMemo(() => {
    const b = seen && beforeChanges(seen);
    return b && calcOf(b, sheetTime(clock()));
  }, [seen, clock]);
  const { row, col } = at;
  const plan = useMemo(() => planByAge(tab, place, calc, before, { row, col }, clock().getFullYear()), [tab, place, calc, before, row, col, clock]);
  if (!plan) return null;
  const { ages, now: worth, was } = plan;
  const [gone, went] = [runsOut(ages, worth), was && runsOut(ages, was)];
  const end = ages[ages.length - 1];
  return (
    <Graph
      title="Investments over the years"
      says={
        <>
          {plan.name && `${plan.name}: `}
          {plan.name ? 'the' : 'The'} money <Tone good={gone === null}>{gone === null ? `lasts past ${end}` : `runs out at ${gone}`}</Tone>
          {was ? <> now. Before your changes it {went === null || went === undefined ? `lasted past ${end}` : `ran out at ${went}`}.</> : '.'}
        </>
      }
      dates={ages.map(String)}
      lines={[
        { key: 'now', label: was ? 'With your changes' : 'Investments', values: worth, colour: 'var(--accent)', bold: true },
        was && { key: 'was', label: 'Before', values: was, colour: 'var(--want)', dashed: true },
      ]}
      height={230}
      zero={0}
      xEvery={ages.length > 25 ? 10 : 5}
      xFormat={(age) => `Age ${age}`}
      at={plan.at < 0 ? ages.length - 1 : plan.at}
    />
  );
}
