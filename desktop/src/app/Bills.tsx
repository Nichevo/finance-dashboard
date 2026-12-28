/** What comes out of the main bank account and into it, day by day, and how low that takes it. */
import { useMemo, useState } from 'react';
import { billsOf, choicesOf, comingUp, dropBill, findBills, keepBill, takeBack, typeBalance, type Ahead, type Bill, type BillNow, type Coming, type Every } from '../model/bills';
import { balanceIn } from '../model/akahu';
import type { Book } from '../model/book';
import { addDays, addMonths, dateLabel, dayLabel, monthLabel } from '../model/dates';
import { TABLE_NAMES } from '../model/statements';
import { toAmount } from '../model/text';
import { BillCalendar, firstMonth, lastMonth } from './BillCalendar';
import { dollars, money } from './format';
import { Graph, Tone } from './Graphs';
import { Dialog, Mark } from './parts';
import type { Session, State } from './session';
import { Choice } from './TableTools';
import { readOver, useSaved } from './tableView';

const OFTEN: Record<Every, string> = { week: 'Every week', twoWeeks: 'Every 2 weeks', fourWeeks: 'Every 4 weeks', month: 'Every month', quarter: 'Every 3 months', halfYear: 'Every 6 months', year: 'Every year', once: 'Once' };
const FAR = { 31: '1 month', 62: '2 months', 92: '3 months', 183: '6 months' } as const;
type Far = keyof typeof FAR;

/** "$850 out", or "$6,200 in", with "about" when it isn't the same each time. */
const says = ({ amount, isRough }: Pick<BillNow, 'amount' | 'isRough'>) => `${isRough ? 'about ' : ''}${amount > 0 ? '+' : ''}${dollars(Math.abs(amount))}`;
const whenText = (b: Bill) => (b.every === 'once' ? dateLabel(b.date) : ['month', 'quarter', 'halfYear', 'year'].includes(b.every) ? `${OFTEN[b.every]}, on ${b.every === 'year' ? dayLabel(b.date) : `the ${Number(b.date.slice(8))}${ending(Number(b.date.slice(8)))}`}` : `${OFTEN[b.every]}, such as ${dayLabel(b.date)}`);
const ending = (n: number) => (n > 3 && n < 21 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));

function BillDialog({ bill, today, onKeep, onDrop, onClose }: { bill: BillNow | null; today: string; onKeep: (b: Bill) => void; onDrop?: () => void; onClose: () => void }) {
  const [name, setName] = useState(bill?.name ?? '');
  const [side, setSide] = useState<'out' | 'in'>(bill && bill.amount > 0 ? 'in' : 'out');
  const [every, setEvery] = useState<Every>(bill?.every ?? 'month');
  const [date, setDate] = useState(bill?.date ?? addDays(today, 7));
  // What its bank rows say stays that way until another amount is typed.
  const [amount, setAmount] = useState(bill && !bill.isRough ? String(Math.abs(bill.amount)) : '');
  const n = toAmount(amount);
  const goesByRows = !!bill?.match && !amount.trim();
  const isRight = !!name.trim() && /^\d{4}-\d\d-\d\d$/.test(date) && (goesByRows || (n !== null && n > 0));
  return (
    <Dialog title={bill ? bill.name : 'A bill with a date'} onClose={onClose}>
      <form
        className="bill-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isRight) return;
          const isSame = bill && !bill.isRough && n === Math.abs(bill.amount) && side === (bill.amount > 0 ? 'in' : 'out');
          const typed = goesByRows || (bill?.match && isSame) ? undefined : side === 'in' ? n! : -n!;
          onKeep({ id: bill?.id ?? crypto.randomUUID().slice(0, 8), name: name.trim(), every, date, ...(typed !== undefined && { amount: typed }), ...(bill?.match && { match: bill.match }) });
          onClose();
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Choice label="Which way" all={{ out: 'Goes out', in: 'Comes in' }} value={side} onChoose={setSide} />
        <label>
          Amount
          <input className="number" inputMode="decimal" value={amount} placeholder={bill?.match ? `As in your bank rows, ${says(bill)}` : '0.00'} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          How often
          <select value={every} onChange={(e) => setEvery(e.target.value as Every)}>
            {(Object.keys(OFTEN) as Every[]).map((k) => (
              <option key={k} value={k}>
                {OFTEN[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {every === 'once' ? 'On' : 'One of its days'}
          <span className="with-date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            {/* The box writes it the way that Windows does. */}
            {date && <small className="muted">{dateLabel(date)}</small>}
          </span>
        </label>
        <footer>
          {bill && onDrop && (
            <button type="button" onClick={() => (onDrop(), onClose())}>
              {bill.match ? 'This isn’t a bill' : 'Remove'}
            </button>
          )}
          <button className="primary" disabled={!isRight}>
            {bill ? 'Keep' : 'Add'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function BalanceDialog({ start, today, onKeep, onClose }: { start: Ahead['start'] | null; today: string; onKeep: (amount: number | null) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const n = toAmount(text);
  return (
    <Dialog title="What is in the account today" onClose={onClose}>
      <form
        className="bill-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (n === null) return;
          onKeep(n);
          onClose();
        }}
      >
        <p className="muted">For {dateLabel(today)}. The next statement that you add after that takes over again.</p>
        <label>
          {TABLE_NAMES.account}
          <input className="number" inputMode="decimal" value={text} placeholder={start ? start.amount.toFixed(2) : '0.00'} onChange={(e) => setText(e.target.value)} />
        </label>
        <footer>
          {start?.from === 'you' && (
            <button type="button" onClick={() => (onKeep(null), onClose())}>
              Go by the statement again
            </button>
          )}
          <button className="primary" disabled={n === null}>
            Keep
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function Days({ coming, onOpen }: { coming: Coming[]; onOpen: (b: BillNow) => void }) {
  if (!coming.length) return <p className="done">Nothing comes in this time.</p>;
  return (
    <table className="rows bills">
      <thead>
        <tr>
          <th className="date">Day</th>
          <th>What</th>
          <th className="number">Amount</th>
          <th className="number">In the account then</th>
        </tr>
      </thead>
      <tbody>
        {coming.map((c, i) => {
          const isNew = !i || coming[i - 1].date.slice(0, 7) !== c.date.slice(0, 7);
          return [
            isNew && (
              <tr key={c.date.slice(0, 7)} className="month-line">
                <th colSpan={4}>{monthLabel(c.date.slice(0, 7))}</th>
              </tr>
            ),
            <tr key={`${c.date} ${c.bill.id}`}>
              <td className="date">{dayLabel(c.date)}</td>
              <td>
                <button className="link" onClick={() => onOpen(c.bill)}>
                  {c.bill.name}
                </button>
                {c.isLate && <small className="muted"> expected before now</small>}
                {c.bill.kind === 'card' && <small className="muted"> on {TABLE_NAMES.card}</small>}
              </td>
              <td className={c.bill.amount > 0 ? 'number amount in' : 'number'}>{says(c.bill)}</td>
              <td className="number">{c.balance === undefined ? '' : <span className={c.balance < 0 ? 'bad' : undefined}>{dollars(c.balance)}</span>}</td>
            </tr>,
          ];
        })}
      </tbody>
    </table>
  );
}

export function Bills({ state, session }: { state: State; session: Session }) {
  const { book } = state;
  const today = session.today();
  const [far, setFar] = useState<Far>(62);
  const [withOthers, setWithOthers] = useState(true);
  const [open, setOpen] = useState<BillNow | 'new' | 'balance' | null>(null);
  const [{ as }, show] = useSaved('bills', readOver<{ as: 'list' | 'calendar' }>({ as: 'list' }));
  const isCalendar = as === 'calendar';
  const [month, setMonth] = useState(() => firstMonth(today));
  const until = isCalendar ? addDays(`${addMonths(month, 1)}-01`, 31) : addDays(today, far);
  const { is: akahu } = state.akahu;
  const ahead = useMemo(() => comingUp(book, until, withOthers, akahu && balanceIn(akahu)), [book, until, withOthers, akahu]);
  const all = useMemo(() => billsOf(book), [book]);
  const not = useMemo(() => findBills(book).filter((f) => choicesOf(book).not.includes(f.bill.match!)), [book]);
  const plan = (how: (b: Book) => Book, label: string, toast?: string) => session.plan(how, label, toast);
  const isOld = ahead && ahead.start.date < addDays(today, -3);
  /** The lowest from today on: what was before isn't news any more. */
  const from = ahead ? Math.max(0, ahead.days.indexOf(today)) : 0;
  const lowest = ahead ? ahead.balance.reduce((low, n, i) => (i >= from && n < ahead.balance[low] ? i : low), from) : 0;
  /** What the balance goes by. */
  const how = ahead && (
    <>
      <p className="small">
        Goes on from {money(ahead.start.amount)} on {dayLabel(ahead.start.date)}, {{ you: 'which you typed in', akahu: 'from Akahu', statement: 'from your statement' }[ahead.start.from]}.{' '}
        <button className="link small" onClick={() => setOpen('balance')}>
          Type in today’s
        </button>
      </p>
      {isOld && <Mark ok={false}>That was a while ago. With today’s balance, this is much closer.</Mark>}
      <label className="tick small">
        <input type="checkbox" checked={withOthers} onChange={(e) => setWithOthers(e.target.checked)} /> Count {dollars(Math.abs(ahead.others))} a month {ahead.others > 0 ? 'in' : 'out'} for everything else, as in a usual month
      </label>
    </>
  );
  const none = (
    <section className="card">
      <p>There is no balance to go on from yet. Add a bank statement, or type in what is in the account.</p>
      <button onClick={() => setOpen('balance')}>Type in today’s balance</button>
    </section>
  );
  return (
    <div className="screen">
      <header className="screen-head">
        {isCalendar ? (
          <div className="month-switch">
            <button className="plain" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Month before">
              ‹
            </button>
            <h1>{monthLabel(month)}</h1>
            <button className="plain" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= lastMonth(today)} aria-label="Month after">
              ›
            </button>
          </div>
        ) : (
          <h1>Bills</h1>
        )}
        <div className="actions">
          <Choice label="How to show them" all={{ list: 'List', calendar: 'Calendar' }} value={as} onChoose={(to) => show({ as: to })} />
          {!isCalendar && <Choice label="How far ahead" all={Object.fromEntries(Object.entries(FAR)) as Record<string, string>} value={String(far)} onChoose={(v) => setFar(Number(v) as Far)} />}
          <button onClick={() => setOpen('new')}>+ Add a bill</button>
        </div>
      </header>
      {isCalendar ? (
        <div className="beside-bills">
          {!ahead && none}
          <BillCalendar book={book} ahead={ahead} month={month} today={today} onOpen={setOpen}>
            {how}
          </BillCalendar>
        </div>
      ) : (
        <div className="columns bill-columns">
          <section className="card work">
            <Days coming={(ahead?.coming ?? []).filter((c) => c.date >= today || c.isLate)} onOpen={setOpen} />
          </section>
          <div className="beside-bills">
            {ahead ? (
              <Graph
                title={TABLE_NAMES.account}
                says={
                  <>
                    Lowest: <Tone good={ahead.balance[lowest] >= 0}>{dollars(ahead.balance[lowest])}</Tone> on {dateLabel(ahead.days[lowest])}.
                  </>
                }
                dates={ahead.days.slice(from)}
                lines={[{ key: 'balance', label: 'In the account', values: ahead.balance.slice(from), colour: 'var(--accent)' }]}
                height={190}
                xEvery={Math.ceil((ahead.days.length - from) / 5)}
                xTick={dayLabel}
                xFormat={dateLabel}
                zero={0}
                at={lowest - from}
              >
                {how}
              </Graph>
            ) : (
              none
            )}
            <section className="card bill-list">
              <h2>{all.length ? 'What comes and goes' : 'No bills yet'}</h2>
              <p className="muted small">What your bank rows show again and again, and what you added. Click one to change it.</p>
              <ul>
                {[...all].sort((a, b) => a.amount - b.amount).map((b) => (
                  <li key={b.id}>
                    <button className="link" onClick={() => setOpen(b)}>
                      {b.name}
                    </button>
                    <span className={b.amount > 0 ? 'amount in' : 'amount'}>{says(b)}</span>
                    <small className="muted">
                      {whenText(b)}
                      {b.kind === 'card' && `, on ${TABLE_NAMES.card}`}
                    </small>
                  </li>
                ))}
              </ul>
              {not.length > 0 && (
                <details>
                  <summary className="small">Not a bill ({not.length})</summary>
                  <ul>
                    {not.map(({ bill }) => (
                      <li key={bill.id}>
                        <span>{bill.name}</span>
                        <button className="link small" onClick={() => plan((b) => takeBack(b, bill.match!), `${bill.name} as a bill`)}>
                          It is one
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          </div>
        </div>
      )}
      {open === 'balance' && <BalanceDialog start={ahead?.start ?? null} today={today} onKeep={(amount) => plan((b) => typeBalance(b, amount === null ? null : { date: today, amount }), 'the balance of today')} onClose={() => setOpen(null)} />}
      {open && open !== 'balance' && (
        <BillDialog
          bill={open === 'new' ? null : open}
          today={today}
          onKeep={(bill) => plan((b) => keepBill(b, bill), bill.name)}
          onDrop={open === 'new' ? undefined : () => plan((b) => dropBill(b, open), `removing ${open.name}`, open.match ? `${open.name} doesn’t count as a bill any more.` : `Removed ${open.name}.`)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
