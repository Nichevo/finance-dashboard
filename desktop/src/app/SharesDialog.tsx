import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../model/book';
import { addDays, dateLabel } from '../model/dates';
import { worthAt } from '../model/holdingEdit';
import { fundOf, FUNDS } from '../model/funds';
import { linkedShares } from '../model/linkedShares';
import { VALUE_DAY, valueDate, worthsOf, type Holding } from '../model/holdings';
import { lastDue, pricedAt, worthOn } from '../model/priced';
import { codeOf, localDay, quoteOn, rateOn, type Prices } from '../model/prices';
import { canHold, moneyIn, readSymbol, type Share } from '../model/shares';
import { placeShares } from '../model/sharesTab';
import { toAmount } from '../model/text';
import { titlesOf } from '../model/workbooks';
import { list, money, plural, when } from './format';
import { Dialog, Mark } from './parts';
import type { Session, State } from './session';

/** A line as it is being typed. */
interface Line {
  id: number;
  in: string;
  name: string;
  symbol: string;
  units: string;
}
let ids = 0;
const lineOf = (s: Share): Line => ({ ...s, id: ++ids, units: String(s.units) });

/** How often it looks for new prices while this is open. */
const LOOK_AGAIN = 5000;
const [two, four] = [2, 4].map((digits) => new Intl.NumberFormat('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: digits }));
/** Small ones need more decimals: 0.0725, 4.072 and 189.07. */
const priceText = (n: number) => (n < 10 ? four : two).format(n);

/** What is wrong with a line, or null. */
function problemOf({ symbol, units }: Line): string | null {
  if (readSymbol(symbol) === null) return symbol.trim() ? `${symbol.trim()} can’t be a symbol.` : 'Each of them needs its symbol.';
  return toAmount(units) === null ? `Type how many ${symbol.trim().toUpperCase()} you have, such as 12.5.` : null;
}
const isBlank = (l: Line) => ![l.name, l.symbol, l.units].some((t) => t.trim());
/** The lines that say what they are and how many there are. */
const sharesFrom = (lines: Line[]): Share[] => lines.filter((l) => !problemOf(l)).map((l) => ({ in: l.in, name: l.name.trim() || readSymbol(l.symbol)!, symbol: readSymbol(l.symbol)!, units: toAmount(l.units)! }));

/** Where the prices come from, and how old they are. */
function Status({ prices, noPrices, today }: { prices: Prices | null; noPrices: string | null; today: string }) {
  if (noPrices) return <Mark ok={false}>{noPrices}</Mark>;
  if (!prices) return <Mark ok={false}>There are no prices yet. MarketMonitor looks them up: open its newest version on this PC, and they turn up here.</Mark>;
  const saved = when(Date.parse(prices.saved));
  return localDay(prices.saved) < addDays(today, -1) ? <Mark ok={false}>These prices were saved {saved}. Open MarketMonitor on this PC to get new ones.</Mark> : <Mark ok>Prices from MarketMonitor, saved {saved}</Mark>;
}

/** What the last value would be by these prices, next to the one that is in the table. */
function lastValue(book: Book, prices: Prices, h: Holding, today: string): string {
  const month = lastDue(book, today);
  const n = pricedAt(book, prices, h, month, today);
  if (n === undefined) return '';
  const day = dateLabel(valueDate(book, month));
  const typed = worthAt(book, month, h.key) === null ? undefined : worthsOf(book).at(month, h.key);
  if (typed === undefined) return `${money(n)} on ${day}`;
  return `${money(n)} on ${day}, ${Math.abs(typed - n) < 0.005 ? 'as in the table' : `and the table has ${money(typed)}`}`;
}

/** The shares that your investments are made of, with their prices. */
export function SharesDialog({ state, session, toWorkbook, onClose }: { state: State; session: Session; toWorkbook: (key: string) => void; onClose: () => void }) {
  const { book, prices, noPrices } = state;
  const today = session.today();
  const [lines, setLines] = useState<Line[]>(() => (book.shares ?? []).map(lineOf));
  const [tried, setTried] = useState(false);
  /** The line whose symbol is being typed. It isn't asked for until it is whole. */
  const [typing, setTyping] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const newest = useRef<HTMLInputElement>(null);
  /** The holdings whose shares a workbook has a line for. Those are typed there. */
  const linked = useMemo(() => linkedShares(book, session.time()), [book, session]);
  const isLinked = (key: string) => !!linked?.shares.some((s) => s.in === key);
  const title = linked && titlesOf(book.workbooks).get(linked.key);

  const shares = sharesFrom(lines);
  const asked = useRef(shares);
  asked.current = sharesFrom(lines.filter((l) => l.id !== typing).map((l) => ({ ...l, units: l.units.trim() || '0' })));
  useEffect(() => {
    void session.price(asked.current);
    const t = setInterval(() => void session.price(asked.current), LOOK_AGAIN);
    return () => clearInterval(t);
  }, [session]);

  const change = (id: number, part: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...part } : l)));
  /** The name of a fund, when the line has no name yet. */
  const named = (l: Line, symbol: string) => {
    const [is, was] = [symbol, l.symbol].map((s) => fundOf(readSymbol(s) ?? '')?.name);
    return is && (!l.name.trim() || l.name === was) ? { name: is } : {};
  };
  const add = (key: string) => {
    setLines([...lines, { id: ++ids, in: key, name: '', symbol: '', units: '' }]);
    setTimeout(() => newest.current?.focus());
  };
  const load = async () => {
    const its = await session.sharesFrom();
    if (!its) return;
    if (!its.found.length) return setNote(`${its.file} has no shares with a price from Google in it.`);
    // The tool has that workbook now, and the shares that are in it.
    if (its.isKept) {
      const now = session.get().book.shares ?? [];
      const theirs = new Set(linkedShares(session.get().book, session.time())?.shares.map((s) => s.in));
      setLines([...lines.filter((l) => !theirs.has(l.in)), ...now.filter((s) => theirs.has(s.in)).map(lineOf)]);
      return setNote(`${its.isLooked ? `${its.file} was only compared, because the tool leads` : `${its.file} is in the tool now`}. Your shares go by the lines that it has for them.`);
    }
    const { shares: placed, lost } = placeShares(book, its.found);
    const replaced = new Set(placed.map((s) => s.in));
    setLines([...lines.filter((l) => !replaced.has(l.in)), ...placed.map(lineOf)]);
    setNote(`Found ${plural(placed.length, 'line')} in ${its.file}. Look them over, then save.${lost.length ? ` No holding here has the name of ${list(lost)}, so what is in there was left out.` : ''}`);
  };
  const problem = lines.filter((l) => !isBlank(l)).map(problemOf).find(Boolean);
  const save = () => {
    if (problem) return setTried(true);
    session.shares(shares);
    onClose();
  };

  const draft: Book = { ...book, shares };
  const can = book.holdings.filter(canHold);
  const groups = can.filter((h) => lines.some((l) => l.in === h.key));
  const others = can.filter((h) => !groups.includes(h));
  const last = lines[lines.length - 1]?.id;
  const rates = !prices ? [] : book.holdings.flatMap((h) => {
    const rate = h.is === 'rate' ? rateOn(prices, codeOf(h.name) ?? '', today) : undefined;
    return rate === undefined ? [] : [`${h.name} ${rate.toFixed(4)}`];
  });

  const line = (l: Line) => {
    const isFixed = isLinked(l.in);
    const symbol = readSymbol(l.symbol);
    const quote = prices && symbol ? quoteOn(prices, symbol, today) : undefined;
    const n = toAmount(l.units);
    const isUnknown = !!symbol && !!prices?.unknown.has(symbol);
    const bad = tried && !isBlank(l);
    return (
      <tr key={l.id}>
        <td>
          <input ref={l.id === last ? newest : undefined} aria-label="Name" disabled={isFixed} value={l.name} onChange={(e) => change(l.id, { name: e.target.value })} />
        </td>
        <td>
          <input aria-label="Symbol" disabled={isFixed} className="symbol" list="funds" aria-invalid={isUnknown || (bad && !symbol)} value={l.symbol} onChange={(e) => change(l.id, { symbol: e.target.value, ...named(l, e.target.value) })} onFocus={() => setTyping(l.id)} onBlur={() => setTyping(null)} />
        </td>
        <td>
          <input aria-label="Units" disabled={isFixed} className="number" inputMode="decimal" aria-invalid={bad && n === null} value={l.units} onChange={(e) => change(l.id, { units: e.target.value })} />
        </td>
        <td className="number">
          {quote ? moneyIn(symbol!) ? <span className="muted">1 {quote.code} = {money(1 / quote.rate)}</span> : <>{priceText(quote.price)} <small className="muted">{quote.code}</small></> : isUnknown ? <span className="bad">{fundOf(symbol) ? 'Needs a newer MarketMonitor' : 'Yahoo doesn’t have it'}</span> : symbol && prices && <span className="muted">Looking it up…</span>}
        </td>
        <td className="number">{quote && n !== null && money((n * quote.price) / quote.rate)}</td>
        <td>
          {!isFixed && (
            <button type="button" className="plain" aria-label={`Remove ${l.name || 'this line'}`} title="Remove this one" onClick={() => setLines(lines.filter((x) => x !== l))}>
              ✕
            </button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <Dialog title="Shares and prices" onClose={onClose}>
      <form
        className="types-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="muted">From the {VALUE_DAY}st of each month, the table fills in what these were worth on that day, and the exchange rates. What you type there yourself always stays.</p>
        <Status prices={prices} noPrices={noPrices} today={today} />
        {linked && (
          <p>
            What is grey comes from your {title} tabs, so that you type how many you have in one place.{' '}
            <button type="button" className="link" onClick={() => toWorkbook(linked.key)}>
              Go to {title}
            </button>
          </p>
        )}
        {lines.length > 0 && (
          <div className="shares">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th title="What Yahoo calls it: ABC.NZ in New Zealand, ABC.AX in Australia, only ABC in America, and $USD for US dollars">Symbol</th>
                  <th className="number">Units</th>
                  <th className="number">Price now</th>
                  <th className="number">Worth</th>
                  <th />
                </tr>
              </thead>
              {groups.map((h) => {
                const its = shares.filter((s) => s.in === h.key);
                const worth = prices ? its.map((s) => worthOn(prices, s, today)) : [];
                const isWhole = worth.length > 0 && !worth.includes(undefined);
                return (
                  <tbody key={h.key}>
                    <tr className="group">
                      <th colSpan={4} scope="rowgroup">
                        {h.name} <small className="muted">{prices && its.length > 0 && lastValue(draft, prices, h, today)}</small>
                      </th>
                      <td className="number">{isWhole && money(worth.reduce<number>((n, v) => n + v!, 0))}</td>
                      <td>
                        {!isLinked(h.key) && (
                          <button type="button" className="plain" aria-label={`Add one to ${h.name}`} title="Add one" onClick={() => add(h.key)}>
                            +
                          </button>
                        )}
                      </td>
                    </tr>
                    {lines.filter((l) => l.in === h.key).map(line)}
                  </tbody>
                );
              })}
            </table>
          </div>
        )}
        {lines.length > 0 && <p className="small muted">The symbol is Yahoo’s: ABC.NZ in New Zealand, ABC.AX in Australia, only ABC in America, and $USD for US dollars. Type Simplicity there to choose one of its funds: a unit price comes a day or two later than that of a share.{rates.length > 0 && ` One New Zealand dollar buys ${list(rates)} now.`}</p>}
        <datalist id="funds">
          {FUNDS.map((f) => (
            <option key={f.symbol} value={f.symbol}>
              {f.name}
            </option>
          ))}
        </datalist>
        <div className="ways">
          <select aria-label="Add shares to" value="" onChange={(e) => add(e.target.value)}>
            <option value="">+ Add shares to…</option>
            {[...groups, ...others].filter((h) => !isLinked(h.key)).map((h) => (
              <option key={h.key} value={h.key}>
                {h.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => void load()} title="A copy of a Google sheet that has a line for each of them, as an .xlsx file">
            Load them from a sheet…
          </button>
        </div>
        {note && <p role="status">{note}</p>}
        <footer>
          {tried && problem && <small className="bad">{problem}</small>}
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </footer>
      </form>
    </Dialog>
  );
}
