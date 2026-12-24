import { useMemo } from 'react';
import type { PlanColumn } from '../model/book';
import { headsOf, mainOf, moneyIn } from '../model/planColumns';

/** The plan's columns to choose one from, by their group. With `totals`, those can be chosen as well. */
export function ColumnOptions({ plan, totals }: { plan: PlanColumn[]; totals?: boolean }) {
  const groups = useMemo(() => {
    const [byKey, incomes, heads] = [new Map(plan.map((c) => [c.key, c])), moneyIn(plan), headsOf(plan)];
    const all = new Map<string, PlanColumn[]>();
    for (const c of mainOf(plan)) {
      if (c.holds === 'words' || (c.holds === 'total' && !totals)) continue;
      let head: PlanColumn | undefined = c;
      while (head?.under) head = byKey.get(head.under);
      const isHead = heads.has(c.key);
      const name = c.holds === 'total' && !isHead ? 'Totals' : head && (head !== c || isHead) ? head.name : incomes.has(c.key) ? 'Income' : 'Other';
      all.set(name, [...(all.get(name) ?? []), c]);
    }
    return [...all].map(([name, columns]) => ({ name, columns: columns.map((c) => ({ key: c.key, name: heads.has(c.key) ? `${c.name}, total` : c.name })) }));
  }, [plan, totals]);
  return groups.map(({ name, columns }) => (
    <optgroup key={name} label={name}>
      {columns.map((c) => (
        <option key={c.key} value={c.key}>
          {c.name}
        </option>
      ))}
    </optgroup>
  ));
}
