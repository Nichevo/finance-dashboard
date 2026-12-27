/** A stand-in for the program that gets bank rows from Akahu, with made-up accounts, for the tests, the demo and pictures. */
import { noAkahu, type Akahu, type AkahuChoices, type AkahuRow } from '../model/akahu';
import { addDays, addMonths, monthOf } from '../model/dates';
import { COLUMNS } from '../model/statements';
import type { FakeRow } from './world';

const W = (name: string) => COLUMNS.wise.indexOf(name);
/** The start of that day in New Zealand, as Akahu writes it. In these months, that is 13 hours ahead. */
const at = (day: string) => `${addDays(day, -1)}T11:00:00.000Z`;

export const TOKENS = { app: 'app_token_EXAMPLE', user: 'user_token_EXAMPLE' };

/** What came after the last statement: days later, account, words, amount, shop, note. */
const AFTER: [number, string, string, number, string, string][] = [
  [1, 'acc_account', 'SAMPLE EMPLOYER', 6200, '', 'SALARY'],
  [1, 'acc_card', 'FRESHMART 0412', -88.4, 'Freshmart', ''],
  [2, 'acc_card', 'CORNER CAFE', -17.5, 'Corner Cafe', ''],
  [2, 'acc_card', 'CORNER CAFE', -17.5, 'Corner Cafe', ''],
  [3, 'acc_account', 'LOAN - PRINCIPAL 0091', -850, '', ''],
  [4, 'acc_card', 'SQ *LS4471', -46, 'Quayside Hotel', ''],
  [5, 'acc_wise', 'Harbour Books', -12, '', ''],
  [6, 'acc_card', 'FUELSTOP 88', -81.2, 'Fuelstop', ''],
];

/** What Akahu has: the last weeks of the statements, a day later on the card, and what came after them. */
export function fakeAkahu(rows: FakeRow[]): Pick<Akahu, 'accounts' | 'rows'> {
  // The statements go up to the end of the month.
  const last = addDays(`${addMonths(monthOf(rows.reduce((d, r) => (r.date > d ? r.date : d), '')), 1)}-01`, -1);
  const from = addDays(last, -40);
  const known = rows.filter((r) => r.date >= from && (r.kind !== 'wise' || r.raw[W('Currency')] === 'USD')).map((r, i): AkahuRow => {
    const amount = Number(r.raw[r.kind === 'wise' ? W('Amount') : 6]);
    const what = r.kind === 'card' ? r.raw[5] : r.kind === 'account' ? r.raw[4] || r.raw[5] : r.raw[W('Description')];
    return { id: `trans_${i}`, account: `acc_${r.kind}`, date: at(r.kind === 'card' ? addDays(r.date, -1) : r.date), amount: r.kind === 'card' ? -amount : amount, what, shop: '', note: r.kind === 'account' ? r.raw[5] : '' };
  });
  const after = AFTER.map(([days, account, what, amount, shop, note], i): AkahuRow => ({ id: `trans_new${i}`, account, date: at(addDays(last, days)), amount, what, shop, note }));
  const seen = at(addDays(last, 7));
  const account = { currency: 'NZD', balance_at: seen, rows_at: seen, works: true, official: true };
  return {
    accounts: [
      { ...account, id: 'acc_account', bank: 'Sample Bank', name: 'Everyday', number: '12-3456-0012345-00', balance: 7412.6 },
      { ...account, id: 'acc_card', bank: 'Sample Bank', name: 'Rewards card', number: '1234-****-****-1234', balance: -610.35 },
      { ...account, id: 'acc_savings', bank: 'Sample Bank', name: 'Savings', number: '12-3456-0012345-01', balance: 5000 },
      { ...account, id: 'acc_wise', bank: 'Wise', name: 'US dollars', number: '', currency: 'USD', balance: 240.1, official: false },
    ],
    rows: [...known, ...after],
  };
}

/** What Akahu itself says when it is asked for this address, for trying the real program. */
export function akahuSays(world: Pick<Akahu, 'accounts' | 'rows'>, path: string): object {
  if (path === '/v1/accounts')
    return {
      success: true,
      items: world.accounts.map((a) => ({
        _id: a.id,
        name: a.name,
        status: a.works ? 'ACTIVE' : 'INACTIVE',
        formatted_account: a.number,
        connection: { name: a.bank, connection_type: a.official ? 'official' : 'classic' },
        balance: { current: a.balance, currency: a.currency },
        refreshed: { balance: a.balance_at, transactions: a.rows_at },
      })),
    };
  const account = path.split('/')[3];
  const items = world.rows
    .filter((r) => r.account === account)
    .map((r) => ({ _id: r.id, date: r.date, amount: r.amount, description: r.what, merchant: r.shop ? { name: r.shop } : undefined, meta: { particulars: r.note } }));
  return { success: true, items, cursor: { next: null } };
}

/** Answers like the program does. */
export function akahuProgram(world: Pick<Akahu, 'accounts' | 'rows'>) {
  let is: Akahu | null = null;
  const used = () => world.rows.filter((r) => is!.choices.accounts[r.account]);
  return async (command: string, input?: string): Promise<string | null> => {
    if (command === 'keys') {
      const { app, user } = JSON.parse(input!) as typeof TOKENS;
      if (app !== TOKENS.app || user !== TOKENS.user) throw new Error('Akahu doesn’t take these two tokens. Copy them again from your page at Akahu.');
      is = { ...(is ?? noAkahu()), key: true, accounts: world.accounts };
    } else if (command === 'choose') {
      is = { ...(is ?? noAkahu()), choices: JSON.parse(input!) as AkahuChoices };
      is = { ...is, rows: is.rows.filter((r) => is!.choices.accounts[r.account]) };
    } else if (command === 'get') is = { ...is!, rows: used(), at: Date.now() };
    else if (command === 'forget') is = null;
    return is && JSON.stringify(is);
  };
}
