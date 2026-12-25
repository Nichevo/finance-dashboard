/** Below the graph of a plan by age: what the plan leans on, and how often the money lasts when returns go up and down. */
import { useEffect, useRef, useState } from 'react';
import type { Book } from '../model/book';
import type { AppPart } from '../model/forApp';
import { percent, risksIn, type Case, type Risks } from '../model/planRisks';
import { short, whole } from './format';
import { Graph, Tone, useSettled } from './Graphs';

/** Works it out bit by bit, so that typing goes on in the meantime. What there was before stays until then. */
function useRisks(book: Book, part: AppPart, clock: () => Date, more: number): { its: Risks | null; isOld: boolean } {
  const seen = useSettled(book);
  // It changes with the book, and only then.
  const spent = useRef(more);
  useEffect(() => {
    spent.current = more;
  });
  const [found, set] = useState<{ of: Book; its: Risks | null } | null>(null);
  useEffect(() => {
    if (!seen) return;
    const steps = risksIn(seen, part, clock(), spent.current);
    let timer = setTimeout(function next() {
      const { done, value } = steps.next();
      if (done) set({ of: seen, its: value });
      else timer = setTimeout(next);
    });
    return () => clearTimeout(timer);
  }, [seen, part, clock]);
  return { its: found?.its ?? null, isOld: found?.of !== book };
}

/** `more` is what someone tries out to spend on top of the plan, which is in the book already. */
export function RiskCards({ book, part, clock, isTrying, more }: { book: Book; part: AppPart; clock: () => Date; isTrying: boolean; more: number }) {
  const { its, isOld } = useRisks(book, part, clock, more);
  if (!its) return null;
  return (
    <>
      <PlanCheck its={its} isOld={isOld} isTrying={isTrying} />
      {its.chance && <ChanceGraph chance={its.chance} isOld={isOld} />}
    </>
  );
}

function PlanCheck({ its: { cases, ages, at }, isOld, isTrying }: { its: Risks; isOld: boolean; isTrying: boolean }) {
  const [now, ...others] = cases;
  const end = ages[ages.length - 1];
  const failing = others.filter((c) => c.gone !== null);
  const line = (c: Case) => (
    <li key={c.key}>
      <strong>{c.name}</strong>
      <strong className={c.then < 0 ? 'amount bad' : 'amount'}>{c.then < 0 ? 'Gone' : short(c.then)}</strong>
      <small className="muted">{c.says}</small>
      <small className={c.gone === null ? 'amount muted' : 'amount bad'}>{c.gone !== null ? `runs out at ${c.gone}` : c === now ? `lasts past ${end}` : `${c.then < now.then ? '−' : '+'}${short(Math.abs(c.then - now.then))}`}</small>
    </li>
  );
  return (
    <section className={isOld ? 'card graph risks old' : 'card graph risks'} aria-busy={isOld}>
      <h2>Plan check</h2>
      <p>
        What there is at {at}, {isTrying ? 'with what you are trying out and' : 'with'} one thing changed at a time.{' '}
        {now.gone !== null ? (
          <>The plan itself runs out at <Tone good={false}>{now.gone}</Tone>.</>
        ) : failing.length > 1 && failing.length === others.length ? (
          <>In <Tone good={false}>none of them</Tone> does the money last to {end}.</>
        ) : failing.length ? (
          <>In <Tone good={false}>{failing.length} of {others.length}</Tone> the money doesn’t last to {end}.</>
        ) : (
          <>In each of them the money <Tone good>lasts past {end}</Tone>.</>
        )}
      </p>
      <ul>{cases.map(line)}</ul>
    </section>
  );
}

const SOFT = '#6fb0c4';

function ChanceGraph({ chance: c, isOld }: { chance: NonNullable<Risks['chance']>; isOld: boolean }) {
  const end = c.ages[c.ages.length - 1];
  return (
    <Graph
      title="When returns go up and down"
      isOld={isOld}
      says={
        <>
          The money lasts past {end} in <Tone good={c.lasts >= 0.85 ? true : c.lasts < 0.7 ? false : undefined}>{Math.round(c.lasts * 100)} of 100</Tone> runs.{c.gone !== null && ` When it doesn’t, it is usually gone around ${c.gone}.`}
        </>
      }
      dates={c.ages.map(String)}
      lines={[
        { key: 'high', label: 'One run in ten has more than', values: c.high, from: c.low, colour: SOFT },
        { key: 'mid', label: 'The middle one has', values: c.mid, colour: 'var(--accent)', bold: true },
        { key: 'low', label: 'One in ten has less than', values: c.low, colour: SOFT },
      ]}
      height={200}
      zero={0}
      xEvery={c.ages.length > 25 ? 10 : 5}
      xFormat={(age) => `Age ${age}`}
      at={c.ages.length - 1}
    >
      <p className="small muted">
        {whole(c.runs)} runs with another return every year: {percent(c.mean)} on average, and two years out of three within {percent(c.spread)} of that. A few bad years early on do the most harm.
      </p>
    </Graph>
  );
}
