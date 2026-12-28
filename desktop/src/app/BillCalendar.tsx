/** A month with every bill on its day, and what the account has left at the end of each. */
import { useMemo, type ReactNode } from 'react';
import { paidIn, weeksOf, type Ahead, type BillNow, type Coming } from '../model/bills';
import type { Book } from '../model/book';
import { addDays, addMonths, dateLabel, dayLabel, monthLabel } from '../model/dates';
import { TABLE_NAMES } from '../model/statements';
import { dollars, plural } from './format';
import { Graph, Tone } from './Graphs';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const daysTo = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

interface Props {
  book: Book;
  ahead: Ahead | null;
  month: string;
  today: string;
  onOpen: (b: BillNow) => void;
  /** What the balance goes by, and what there is to choose about that. */
  children: ReactNode;
}

export function BillCalendar({ book, ahead, month, today, onOpen, children }: Props) {
  const weeks = useMemo(() => weeksOf(month), [month]);
  const paid = useMemo(() => paidIn(book, month), [book, month]);
  const days = weeks.flat().filter((d) => d !== null);
  const at = new Map(ahead?.days.map((d, i) => [d, ahead.balance[i]]));
  const balance = days.map((d) => at.get(d) ?? NaN);
  const lowest = balance.reduce((low, n, i) => (days[i] >= today && Number.isFinite(n) && (low < 0 || n < balance[low]) ? i : low), -1);
  const pay = lowest < 0 ? undefined : ahead!.coming.find((c) => c.date > days[lowest] && c.bill.kind === 'account' && c.bill.amount > 0);
  const wait = pay ? daysTo(days[lowest], pay.date) : 0;
  const coming = new Map<string, Coming[]>();
  for (const c of ahead?.coming ?? []) coming.set(c.date, [...(coming.get(c.date) ?? []), c]);
  return (
    <>
      {ahead && lowest >= 0 && (
        <Graph
          title={TABLE_NAMES.account}
          says={
            <>
              Your account goes down to <Tone good={balance[lowest] >= 0}>{dollars(balance[lowest])}</Tone> on <strong>{dateLabel(days[lowest])}</strong>
              {pay && wait <= 31 && `, ${plural(wait, 'day')} before ${pay.bill.name} comes in`}.
            </>
          }
          dates={days}
          lines={[{ key: 'balance', label: 'At the end of the day', values: balance, colour: 'var(--accent)', bold: true }]}
          height={150}
          xEvery={7}
          xTick={dayLabel}
          xFormat={dateLabel}
          zero={0}
          at={lowest}
        >
          {children}
        </Graph>
      )}
      <section className="card calendar">
        <table aria-label={monthLabel(month)}>
          <thead>
            <tr>
              {WEEK.map((d) => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, w) => (
              <tr key={w}>
                {week.map((day, i) => {
                  if (!day) return <td key={i} className="none" />;
                  const its = [
                    ...paid.filter((p) => p.date === day).map((p) => ({ key: p.id, bill: p.bill, amount: p.amount, isPaid: true, isLate: false })),
                    ...(coming.get(day) ?? []).map((c) => ({ key: c.bill.id, bill: c.bill, amount: c.bill.amount, isPaid: false, isLate: !!c.isLate })),
                  ];
                  const left = at.get(day);
                  const next = its.filter((x) => !x.isPaid && x.bill.kind === 'account');
                  const kind = [day === days[lowest] ? 'lowest' : '', day === today ? 'today' : '', day < today ? 'over' : next.some((x) => x.amount > 0) ? 'in' : next.length ? 'out' : ''].filter(Boolean).join(' ');
                  return (
                    <td key={day} className={kind || undefined}>
                      <span className="day">{Number(day.slice(8))}</span>
                      {day >= today && left !== undefined && <small className={left < 0 ? 'left bad' : 'left'} title="In the account at the end of the day">{dollars(left)}</small>}
                      <ul>
                        {its.map((x) => (
                          <li key={x.key} className={x.isPaid || x.bill.kind === 'card' ? 'paid' : undefined} title={[x.bill.name, x.isPaid ? 'paid' : x.bill.isRough && 'about this much', x.isLate && 'expected before now', x.bill.kind === 'card' && `on ${TABLE_NAMES.card}`].filter(Boolean).join(', ')}>
                            <button className="link" onClick={() => onOpen(x.bill)}>
                              {x.bill.name}
                            </button>
                            <span className={x.amount > 0 ? 'amount in' : 'amount'}>
                              {x.amount > 0 && '+'}
                              {dollars(Math.abs(x.amount))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">In the corner is what the account has at the end of the day. Bills in grey are paid already, or go on {TABLE_NAMES.card}.</p>
      </section>
    </>
  );
}

/** The month to open on: the next one, when this one is nearly over. */
export const firstMonth = (today: string) => addDays(today, 5).slice(0, 7);
/** How far there is something to see. */
export const lastMonth = (today: string) => addMonths(today.slice(0, 7), 12);
