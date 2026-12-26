/** How the list of what you bought says how old things are, and which of them it shows. */
import { costNow } from '../../../src/model/assetGroups';
import type { Asset, AssetRow } from '../../../src/model/extras';
import { dateLabel } from '../model/dates';
import { lastedFor, type Lifespan } from '../model/lifespans';
import type { Things, Which } from '../model/things';
import { isDone, type DueJob, type Job, type ToSetUp } from '../model/upkeep';
import { dollars, plural } from './format';

/** "5 months" or "3 years". Less than a month is "" */
function span(years: number): string {
  const months = Math.round(Math.abs(years) * 12);
  return months < 1 ? '' : months < 12 ? plural(months, 'month') : plural(Math.round(months / 12), 'year');
}

/** "7.7 years", "12 years" or "5 months" */
export function inYears(years: number): string {
  if (years < 0.95) return plural(Math.max(1, Math.round(years * 12)), 'month');
  const n = Number(years.toFixed(1));
  return `${n} ${n === 1 ? 'year' : 'years'}`;
}

/** "3 years over", "in 5 months" or "now", for a thing that has this many years to go. */
export function whenDue(years: number): string {
  const how = span(years);
  return !how ? 'now' : years < 0 ? `${how} over` : `in ${how}`;
}

export const WHICH: Record<Which, string> = { all: 'Everything', use: 'What you have now', due: 'Due or past its life', undated: 'No purchase date', unpriced: 'No price', oldPrice: 'Only a price from years ago', maybeGone: 'Maybe gone', gone: 'Sold, broken or gone' };

export interface Mark {
  className: string;
  title: string;
}

/** What there is to say about the ages in the list, by row: which things are past their life, and which ages mean nothing. */
export function ageMarks({ inUse }: Things): Map<number, Mark> {
  return new Map(inUse.flatMap(({ row, age, life }): [number, Mark][] => {
    if (!Number.isFinite(age)) return [[row, { className: 'unknown', title: 'It has no purchase date, so this says nothing about its age' }]];
    if (age < life) return [];
    const over = span(age - life);
    return [[row, { className: 'over', title: `${over ? `${over} past` : 'At'} the ${plural(life, 'year')} that it usually lasts` }]];
  }));
}

/** "The 3 before it lasted 2.4 years." */
export const lastedWords = ({ past, average }: Pick<Lifespan, 'past' | 'average'>, which: string) => (past.length === 1 ? `The one ${which} lasted ${inYears(average)}.` : `The ${past.length} ${which} lasted ${inYears(average)}, on average.`);

export const dayOf = (time: number) => dateLabel(new Date(time).toISOString().slice(0, 10));

/** What there is to say about one row of the list, sentence by sentence. `asset` is what it is now, for a thing that is still there. */
export function aboutThing(row: AssetRow, asset: Asset | undefined, span: Lifespan | undefined, now: Date): string[] {
  const says: string[] = [];
  const cost = costNow(row);
  const paid = row.paid > 0 ? dollars(row.paid) : '';
  if (row.planned) return [Number.isFinite(cost) ? `You mean to buy it, for about ${dollars(cost)}.` : 'You mean to buy it.'];
  if (Number.isFinite(row.bought)) says.push(`Bought on ${dayOf(row.bought)}${paid && ` for ${paid}`}.`);
  else if (paid) says.push(`You paid ${paid}.`);
  if (row.gone) {
    const years = lastedFor(row, now);
    const why = row.status && !/^gone$/i.test(row.status) ? `: ${row.status}` : '';
    says.push(`Gone${Number.isFinite(row.ended) ? ` since ${dayOf(row.ended)}` : ''}${years > 0 ? `, after ${inYears(years)}` : ''}${why.replace(/\.$/, '')}.`);
    return says;
  }
  if (!asset || !Number.isFinite(asset.age)) says.push('Nothing says how old it is.');
  else if (asset.age >= asset.life) says.push(`It is ${inYears(asset.age)} old, past the ${plural(asset.life, 'year')} that the list counts on.`);
  else says.push(`It is ${inYears(asset.age)} old, and the list counts on ${plural(asset.life, 'year')}.`);
  if (span) says.push(lastedWords(span, 'that you had'));
  if (!Number.isFinite(cost)) says.push('It has no price.');
  else if (cost !== row.paid) says.push(`A new one costs about ${dollars(cost)}.`);
  return says;
}

/** What there is to say about the upkeep of one thing: what was done so far, the last one first, and what is due. */
export function aboutUpkeep(all: Job[], due: DueJob[]): string[] {
  const says: string[] = [];
  const jobs = all.filter(isDone);
  const cost = jobs.reduce((n, j) => n + (j.cost > 0 ? j.cost : 0), 0);
  const last = jobs.find((j) => Number.isFinite(j.day));
  if (jobs.length) says.push(`Upkeep so far: ${plural(jobs.length, 'job')}${cost ? ` for ${dollars(cost)}` : ''}${last ? `, ${jobs.length > 1 ? 'the last ' : ''}on ${dayOf(last.day)}` : ''}.`);
  for (const { job, years } of due) says.push(`${job.what || 'Upkeep'}: ${dueWords(years)}.`);
  return says;
}

/** "Kettle, Boilwell, Kitchen": enough to know which one it is. */
export const namedThing = ({ item, brand, room }: Pick<AssetRow, 'item' | 'brand' | 'room'>) => [item, brand !== item && brand, room].filter(Boolean).join(', ');

/** "Service, about every year. Last done on 12 November 2020" */
export function setUpWords({ what, every, last }: ToSetUp): string {
  const day = last ? (Number.isFinite(last.day) ? `. Last done on ${dayOf(last.day)}` : '. The last time has no date') : '';
  return `${what}, about every ${every === 1 ? 'year' : `${every} years`}${day}`;
}

/** "due in 3 months", "due now" or "3 months late" */
export function dueWords(years: number): string {
  const how = span(years);
  return !how ? 'due now' : years < 0 ? `${how} late` : `due in ${how}`;
}
