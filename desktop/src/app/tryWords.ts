/** What to say about a plan with something else tried out in it. */
import { runsOut, type PlanByAge } from '../model/graphs';
import { LATER } from '../model/planRisks';
import { short } from './format';

type Path = Pick<PlanByAge, 'ages' | 'now'>;

/** How long the money lasts now, and what there is at an age that makes sense to compare. */
export function whatComes(plan: Path, tried: Path): string {
  const { ages } = tried;
  const [then, now] = [plan, tried].map((p) => runsOut(p.ages, p.now));
  const at = ages.includes(LATER) ? LATER : ages[ages.length - 1];
  const [had, has] = [plan, tried].map((p) => p.now[p.ages.indexOf(at)]);
  const lasts = now === null ? `The money lasts past ${ages[ages.length - 1]}` : `The money runs out at ${now}`;
  const before = then === now ? '' : now === null ? ` instead of running out at ${then}` : then === null ? ', and in your plan it doesn’t' : ` instead of ${then}`;
  const amount = (n: number) => (n < 0 ? 'nothing' : short(n));
  return `${lasts}${before}.${had < 0 && has < 0 ? '' : ` At ${at} there is ${amount(has)} instead of ${amount(had)}.`}`;
}
