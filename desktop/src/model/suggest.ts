/**
 * Works out a new row's category from the rows you've already done.
 *
 * It fills one in by itself only on strong evidence: the memo is in your own
 * table, the same payee has always been the same thing, or every payee starting
 * with the same two words has. Otherwise it offers up to three guesses and
 * leaves the choice to you. Each choice counts from the next row on.
 */
import { memoOf, type Book, type Txn } from './book';
import { isPart } from './split';
import { catKey, squash } from './text';

export interface Suggestion {
  /** Best guess first, at most three. '' means not counted. Empty when there is nothing to go on. */
  guesses: string[];
  /** Strong enough to fill in without asking. */
  sure: boolean;
  /** The evidence, in words for the screen. */
  why: string;
}

/**
 * Words that give away what kind of place it is, so that a café you've never
 * been to can be guessed from the cafés you have.
 */
const PLACES: [string, RegExp][] = [
  ['eating', /CAFE|COFFEE|ESPRESSO|RESTAURANT|BISTRO|\bBAR\b|EATERY|KITCHEN|PIZZ|SUSHI|BURGER|BAKER|KEBAB|NOODLE|RAMEN|THAI|INDIAN|CURRY|TAKEAWAY|FISH|CHIPS|GRILL|DINER|BREW|TAVERN|\bPUB\b|WINE|GELATO|ICE CREAM|DONUT|ROAST|DUMPLING|CANTINA|TACO|STEAK|DELI|JUICE|TEA\b|FOOD|EATS|CUISINE|BBQ|CHICKEN|MCDONALD|SUBWAY|KFC|DOMINO/],
  ['groceries', /SUPERMARKET|PAK ?N ?SAVE|NEW WORLD|COUNTDOWN|WOOLWORTH|FOUR SQUARE|FRESH ?CHOICE|GROCER|FRUIT|VEGE|BUTCHER|MEAT|MARKET|TRADER JOE|WHOLE FOODS|TESCO|ALDI|LIDL|COLES|IGA\b|MINI ?MART|DAIRY/],
  ['parking', /PARKING|CAR ?PARK|WILSON|PARKMATE/],
  ['fuel', /\bBP\b|Z ENERGY|\bZ\b|MOBIL|CALTEX|GULL|WAITOMO|FUEL|PETROL|SHELL|CHEVRON|CHARGENET|CHARGING/],
  ['rides', /UBER|LYFT|TAXI|CAB\b|TRAIN|RAIL|METRO|TRANSIT|\bBUS\b|FERRY|SHUTTLE|SNAPPER|AT HOP|TRANSPORT|TOLL/],
  ['stays', /HOTEL|MOTEL|INN\b|LODGE|HOSTEL|AIRBNB|BOOKING|EXPEDIA|MARRIOTT|HILTON|HYATT|RESORT|AGODA/],
  ['flights', /AIR ?NZ|AIR NEW ZEALAND|AIRLINE|AIRWAYS|JETSTAR|QANTAS|UNITED|DELTA|AIRPORT|FLIGHT/],
  ['health', /PHARMAC|CHEMIST|MEDICAL|DOCTOR|DENTAL|DENTIST|CLINIC|HEALTH|OPTOM|PHYSIO|HOSPITAL|SKIN|LAB\b/],
  ['home', /BUNNINGS|MITRE|PLACEMAKERS|HARDWARE|GARDEN|PLANTS|NURSERY|PAINT|TIMBER|FURNITURE|BRISCOES|IKEA|HOMEWARE|HOME DEPOT|LOWES/],
  ['clothes', /CLOTH|SHOE|FOOTWEAR|APPAREL|KATHMANDU|MACPAC|ICEBREAKER|ADIDAS|NIKE|UNIQLO|H&M|ZARA|FASHION|BOUTIQUE|TAILOR/],
  ['gadgets', /PB ?TECH|NOEL LEEMING|HARVEY NORMAN|JB ?HI|APPLE|MICROSOFT|GOOGLE|AMAZON|ALIEXPRESS|EBAY|TEMU|ELECTRONIC|COMPUTER|STEAM|GITHUB|OPENAI|ANTHROPIC|CLAUDE|ADOBE|SOFTWARE/],
  ['outings', /CINEMA|THEATRE|TICKET|MUSEUM|GALLERY|\bZOO\b|EVENT|CONCERT|STADIUM|GOLF|GYM|FITNESS|SPORT|CLUB|TOUR|ADVENTURE|PARK\b|BOOK/],
  ['gifts', /FLORIST|FLOWER|GIFT|TOY|JEWEL/],
  ['pets', /\bVET|PET\b|ANIMAL/],
  ['hair', /HAIR|BARBER|BEAUTY|SALON|SPA\b|MASSAGE|NAIL/],
];

/** Letters only, in capitals: numbers and branch codes change from one purchase to the next. */
const plainName = (s: string) => squash(s.toUpperCase().replace(/\d+/g, ' ').replace(/[^A-Z& ]+/g, ' '));

const firstTwo = (t: Txn) => {
  const w = plainName(t.match).split(' ').slice(0, 2).join(' ');
  return w.length > 3 ? w : '';
};

/** Remembered, because the same payees come back every month and this is the slow part. */
const wordsByText = new Map<string, string[]>();

function wordsOf(t: Txn): string[] {
  const text = `${t.match} ${t.kind === 'account' ? t.note : ''}`.toUpperCase();
  let all = wordsByText.get(text);
  if (!all) {
    const words = plainName(text).split(' ').filter((w) => w.length > 2);
    const places = PLACES.filter(([, re]) => re.test(text)).map(([name]) => `#${name}`);
    wordsByText.set(text, (all = [...new Set([...words, ...places])]));
  }
  return all;
}

/** How often each category was used, by name. */
type Tally = Map<string, number>;
const add = (m: Map<string, Tally>, k: string, category: string, n: number) => {
  let t = m.get(k);
  if (!t) m.set(k, (t = new Map()));
  t.set(category, (t.get(category) ?? 0) + n);
};
const ranked = (t: Tally) => [...t].sort((a, b) => b[1] - a[1]);

/** How much a row still says about today: half as much for every year that has passed, but never nothing. */
const weight = (date: string, newest: string) => 0.5 ** (Math.max(0, Date.parse(newest) - Date.parse(date)) / (365 * 86400000)) + 0.02;

export class Matcher {
  private memos: Map<string, string>;
  private byText = new Map<string, Txn[]>();
  private byTwo = new Map<string, Tally>();
  private byWord = new Map<string, Tally>();
  private overall: Tally = new Map();
  /** The spelling to show for each category. */
  private names = new Map<string, string>();
  private newest: string;

  constructor(rows: Txn[], memoRules: { memo: string; category: string }[] = []) {
    this.memos = new Map(memoRules.map((r) => [catKey(r.memo), r.category]));
    this.newest = rows.reduce((d, r) => (r.date > d ? r.date : d), '2000-01-01');
    for (const r of rows) this.learn(r);
  }

  /** Counts a row whose category is known. */
  learn(t: Txn) {
    // A blank category only means "not counted" on Wise. Elsewhere it was just never filled in.
    // And one part of a payment says nothing about the next payment.
    if (isPart(t) || t.category === undefined || (t.category === '' && t.kind !== 'wise')) return;
    const c = catKey(t.category);
    if (!this.names.has(c)) this.names.set(c, squash(t.category));
    const text = `${t.kind}|${t.match.toLowerCase()}`;
    const had = this.byText.get(text);
    if (had) had.push(t);
    else this.byText.set(text, [t]);
    const two = firstTwo(t);
    if (two) add(this.byTwo, `${t.kind}|${two}`, c, 1);
    const w = weight(t.date, this.newest);
    for (const word of wordsOf(t)) add(this.byWord, word, c, w);
    this.overall.set(c, (this.overall.get(c) ?? 0) + w);
  }

  suggest(t: Txn): Suggestion {
    if (t.kind === 'account') {
      const memo = this.memos.get(catKey(memoOf(t)));
      if (memo !== undefined) return { guesses: [memo], sure: true, why: 'In your memo table' };
    }
    const same = t.match ? this.byText.get(`${t.kind}|${t.match.toLowerCase()}`) : undefined;
    if (same) return this.fromSame(t, same);
    const two = firstTwo(t);
    const like = two && t.kind !== 'account' ? this.byTwo.get(`${t.kind}|${two}`) : undefined;
    if (like && like.size === 1) {
      const [[c, n]] = [...like];
      if (n > 1) return { guesses: [this.show(c)], sure: true, why: `Like ${n} others that start with ${two}` };
    }
    const guesses = this.fromWords(t);
    return { guesses, sure: false, why: guesses.length ? 'New payee, guessed from the words' : 'New payee' };
  }

  /** The same payee as before. Where it hasn't always been the same thing, the memo or the amount may settle it. */
  private fromSame(t: Txn, same: Txn[]): Suggestion {
    const votes = (rows: Txn[]) => {
      const m: Tally = new Map();
      for (const r of rows) m.set(catKey(r.category!), (m.get(catKey(r.category!)) ?? 0) + 1);
      return ranked(m);
    };
    const all = votes(same);
    let pick = all;
    let size = same.length;
    let how = same.length === 1 ? 'Same as last time' : `Same as ${same.length} times before`;
    if (all.length > 1 && t.kind === 'account') {
      const memo = t.note ? same.filter((r) => catKey(r.note) === catKey(t.note)) : [];
      const near = same.filter((r) => Math.sign(r.amount) === Math.sign(t.amount) && Math.abs(r.amount - t.amount) <= 0.15 * Math.abs(t.amount));
      const some = memo.length ? memo : near;
      if (some.length) {
        pick = votes(some);
        size = some.length;
        how = memo.length ? 'Same payee and memo as before' : 'Same payee and about the same amount as before';
      }
    }
    const [c, n] = pick[0];
    const sure = pick.length === 1 || (size >= 10 && n / size >= 0.9);
    const guesses = [c, ...pick.slice(1).map((x) => x[0]), ...all.map((x) => x[0])].filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
    return { guesses: guesses.map((x) => this.show(x)), sure, why: sure ? how : `${n} of ${size} times before` };
  }

  /** Which categories these words have gone with, lately more than long ago. */
  private fromWords(t: Txn): string[] {
    const words = wordsOf(t).filter((w) => this.byWord.has(w));
    if (!words.length) return [];
    const sum = [...this.overall.values()].reduce((a, b) => a + b, 0);
    const scores = [...this.overall]
      .filter(([c]) => c !== '' || t.kind === 'wise')
      .map(([c, n]): [string, number] => [c, words.reduce((s, w) => s + Math.log(((this.byWord.get(w)!.get(c) ?? 0) + 0.02) / (n + 6)), Math.log(n / sum))]);
    return scores.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => this.show(c));
  }

  private show(c: string): string {
    return this.names.get(c) ?? c;
  }
}

/**
 * A matcher that has learned from every row that was decided. What the tool
 * filled in by itself only counts once it is in the sheet, so that one wrong
 * guess can't back up the next.
 */
export const matcherFor = (book: Book) => new Matcher(book.rows.filter((r) => r.by !== 'tool' || r.sheetRow), book.memoRules);

/**
 * Fills in what it is sure of. Rows that already have a category are left
 * alone. Returns the same rows, changed ones copied.
 */
export function fillIn(rows: Txn[], matcher: Matcher): Txn[] {
  return rows.map((r) => {
    if (r.category !== undefined) return r;
    const s = matcher.suggest(r);
    if (!s.sure) return r;
    const done: Txn = { ...r, category: s.guesses[0], by: 'tool' };
    return done;
  });
}
