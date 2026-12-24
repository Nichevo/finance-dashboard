/**
 * A made-up household's bank rows, for the tests, the browser demo and
 * screenshots. Every payee, place and amount is invented, from a fixed seed.
 */
import { addDays, monthRange } from '../model/dates';
import type { Kind } from '../model/statements';

export interface FakeRow {
  kind: Kind;
  /** ISO date. */
  date: string;
  /** The statement file's own columns. */
  raw: string[];
  /** The category this household would choose. */
  category: string;
}

export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Payee, place, category, usual amount, times a month. */
const CARD: [string, string, string, number, number][] = [
  ['FRESHMART 0412', 'RIVERTON', 'Groceries', 95, 4],
  ['FRESHMART 0277', 'LAKESIDE', 'Groceries', 62, 2],
  ['GREENGROCER CO', 'RIVERTON', 'Groceries', 28, 2],
  ['CORNER CAFE', 'RIVERTON', 'Lunches', 17, 3],
  ['NOODLE BAR', 'LAKESIDE', 'Lunches', 22, 2],
  ['STREAMFLIX.COM', 'STREAMFLIX', 'Streaming', 21.99, 1],
  ['FUELSTOP 88', 'LAKESIDE', 'Fuel', 78, 2],
  ['CITY PARKING', 'RIVERTON', 'Parking', 9, 2],
  ['PAYPAL *CRAFTSUPPLY', '4029357733', 'Hobbies', 45, 1],
];

/** One-off payees, spread over the months. The last ones turn up in the newest month and have never been seen. */
const ONCE: [string, string, string, number][] = [
  ['OAK STREET FURNITURE', 'RIVERTON', 'House', 640],
  ['HARBOUR DENTAL', 'RIVERTON', 'Health', 185],
  ['SUMMIT OUTDOOR', 'LAKESIDE', 'Clothes', 129],
  ['LAKESIDE THEATRE', 'LAKESIDE', 'Outings', 88],
  ['RIDGE HARDWARE', 'RIVERTON', 'House', 64.2],
  ['BRIGHT SMILE PHARMACY', 'RIVERTON', 'Health', 23.5],
  ['CLOUDBERRY BOOKS', 'LAKESIDE', 'Gifts', 42],
  ['QUAYSIDE HOTEL', 'PORT ALMA', 'Holidays', 219],
];
const NEWEST: [string, string, string, number][] = [
  ['HARBOUR DENTAL', 'RIVERTON', 'Health', 160],
  ['PAPER LANTERN KITCHEN', 'PORT ALMA', 'Lunches', 74.5],
  ['TIDEWATER GARDEN CENTRE', 'LAKESIDE', 'House', 58.9],
  ['PAPER LANTERN KITCHEN', 'PORT ALMA', 'Lunches', 31],
  ['MOSSGROVE GOODS', 'LAKESIDE', 'Gifts', 49.95],
  ['SPARROW & FINCH', 'RIVERTON', 'Gifts', 120],
  ['NORTHGATE PHARMACY', 'RIVERTON', 'Health', 18.4],
];

const two = (n: number) => String(n).padStart(2, '0');
const slash = (iso: string) => iso.replace(/-/g, '/');
const money = (n: number) => n.toFixed(2);
const pick = (rand: () => number, base: number) => Math.round(base * (0.75 + rand() * 0.5) * 100) / 100;

/** Every made-up row from the first month to the last, oldest first within each table. */
export function fakeRows(from = '2025-10', to = '2026-12'): FakeRow[] {
  const rand = seeded(20261223);
  const months = monthRange(from, to);
  const card: { date: string; text: string; category: string; amount: number }[] = [];
  const account: { date: string; type: string; payee: string; memo: string; category: string; amount: number }[] = [];
  months.forEach((m, i) => {
    const day = () => `${m}-${two(1 + Math.floor(rand() * 27))}`;
    for (const [payee, place, category, base, times] of CARD) {
      for (let k = 0; k < times; k++) card.push({ date: day(), text: `${payee.padEnd(24)}${place}`, category, amount: category === 'Streaming' ? base : pick(rand, base) });
    }
    const [payee, place, category, base] = ONCE[i % ONCE.length];
    card.push({ date: day(), text: `${payee.padEnd(24)}${place}`, category, amount: base });
    if (m === to) for (const [p, at, c, a] of NEWEST) card.push({ date: day(), text: `${p.padEnd(24)}${at}`, category: c, amount: a });

    account.push({ date: `${m}-01`, type: 'D/C', payee: 'SAMPLE EMPLOYER', memo: 'SALARY', category: 'Salary', amount: 6200 });
    account.push({ date: `${m}-15`, type: 'D/C', payee: 'SAMPLE EMPLOYER', memo: 'SALARY', category: 'Salary', amount: 6200 });
    account.push({ date: `${m}-03`, type: 'LOAN', payee: '', memo: 'LOAN - PRINCIPAL 0091', category: 'Loan', amount: -850 });
    account.push({ date: `${m}-03`, type: 'LOAN', payee: '', memo: 'LOAN - INTEREST 0091', category: 'Loan interest', amount: -pick(rand, 410) });
    account.push({ date: `${m}-08`, type: 'BILLPAY', payee: 'City Power', memo: 'Bill payment 0012345', category: 'Power', amount: -pick(rand, 190) });
    account.push({ date: `${m}-12`, type: 'A/P', payee: 'Town Council', memo: 'Rates', category: 'Rates', amount: -310 });
    account.push({ date: `${m}-16`, type: 'A/P', payee: 'Sample Invest', memo: 'Index fund', category: 'Index fund', amount: -400 });
    // Two things that came to an end, so that there are columns with only a past.
    if (m < '2025-12') {
      account.push({ date: `${m}-10`, type: 'D/C', payee: 'A Flatmate', memo: 'Share of the house', category: 'Flatmate share', amount: 180 });
      account.push({ date: `${m}-11`, type: 'A/P', payee: 'Lakeside Gym', memo: 'Membership', category: 'Gym', amount: -62 });
    }
    account.push({ date: `${m}-20`, type: 'BILLPAY', payee: 'Card repayment', memo: 'VISA', category: 'Transfers', amount: -1500 });
    account.push({ date: `${m}-22`, type: 'TFR OUT', payee: 'A Friend', memo: i % 3 ? 'Dinner' : 'Concert tickets', category: i % 3 ? 'Lunches' : 'Outings', amount: -(i % 3 ? 40 : 95) });
  });

  const numbered = (date: string, seen: Map<string, number>) => {
    const n = (seen.get(date) ?? 0) + 1;
    seen.set(date, n);
    return `${date.replace(/-/g, '')}${two(n)}`;
  };
  const byDate = <T extends { date: string }>(rows: T[]) => rows.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i)).map((x) => x.r);
  const cardSeen = new Map<string, number>();
  const accountSeen = new Map<string, number>();
  return [
    ...byDate(card).map((r): FakeRow => ({
      kind: 'card',
      date: r.date,
      category: r.category,
      raw: [slash(r.date), slash(addDays(r.date, -2)), numbered(r.date, cardSeen), r.amount < 0 ? 'CREDIT' : 'DEBIT', '0123', r.text, money(r.amount)],
    })),
    ...byDate(account).map((r): FakeRow => ({
      kind: 'account',
      date: r.date,
      category: r.category,
      raw: [slash(r.date), numbered(r.date, accountSeen), r.type, '', r.payee, r.memo, money(r.amount)],
    })),
    ...fakeWise(months, rand),
  ];
}

/** Wise rows: money added in New Zealand dollars, changed to US dollars, then spent. Oldest first. */
function fakeWise(months: string[], rand: () => number): FakeRow[] {
  const out: FakeRow[] = [];
  const balance: Record<string, number> = { NZD: 0, USD: 0 };
  let n = 1000;
  const row = (date: string, time: string, currency: string, amount: number, text: string, category: string, more: Partial<Record<number, string>> = {}, sameId = false) => {
    if (!sameId) n++;
    balance[currency] = Math.round((balance[currency] + amount) * 100) / 100;
    const [y, m, d] = date.split('-');
    const raw = [`${more[21] === 'CARD' ? 'CARD' : 'TRANSFER'}-${n}`, `${d}-${m}-${y}`, `${d}-${m}-${y} ${time}`, String(amount), currency, text, '', String(balance[currency]), ...Array(15).fill('')] as string[];
    for (const [i, v] of Object.entries(more)) raw[Number(i)] = v as string;
    out.push({ kind: 'wise', date, raw, category });
  };
  months.forEach((m, i) => {
    const rate = 0.58 + ((i * 7) % 5) / 100;
    row(`${m}-02`, '09:15:10', 'NZD', 200, 'Topped up balance', '', { 21: 'CREDIT', 22: 'MONEY_ADDED' });
    const usd = Math.round(150 * rate * 100) / 100;
    row(`${m}-02`, '09:20:00', 'NZD', -150, 'Converted 150.00 NZD to USD', '', { 8: 'NZD', 9: 'USD', 10: String(rate), 21: 'DEBIT', 22: 'CONVERSION' });
    row(`${m}-02`, '09:20:00', 'USD', usd, 'Converted 150.00 NZD to USD', '', { 8: 'NZD', 9: 'USD', 10: String(rate), 21: 'CREDIT', 22: 'CONVERSION' }, true);
    row(`${m}-11`, '18:02:31', 'USD', -Math.round((20 + rand() * 15) * 100) / 100, 'Card transaction of USD issued by Pixelforge', 'Software', { 14: 'Pixelforge', 21: 'DEBIT', 22: 'CARD' });
    row(`${m}-19`, '12:44:05', 'NZD', -Math.round((15 + rand() * 20) * 100) / 100, 'Card transaction of NZD issued by Corner Cafe', 'Lunches', { 14: 'Corner Cafe', 21: 'DEBIT', 22: 'CARD' });
  });
  return out;
}
