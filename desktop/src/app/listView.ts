/** How someone sees the list of a tab: sorted, or only some of its rows. */
import { useMemo, useState } from 'react';
import type { LineStep } from '../model/rowSteps';
import type { Calc } from '../model/sheetCalc';
import { arrange, arrangedAfter, hasRule, viewIn, type Arranged, type ListView, type TabList } from '../model/lists';
import type { Tab } from '../model/tabs';

/** By tab, for as long as the tool is open. */
const views = new Map<string, ListView>();

interface Seen {
  now: Arranged | null;
  /** The rows and columns that had been put in and taken out by then. */
  steps: string;
}

/** `key` is the name of the tab, with its workbook. `own` is the list that it is about, when that is known already. */
export function useListView(key: string, tab: Tab, calc: Calc, own?: TabList) {
  const steps = JSON.stringify(tab.steps ?? []);
  const fresh = (view: ListView | null | undefined): Seen => {
    const found = view && viewIn(tab, calc, view, own);
    return { now: found ? arrange(tab, calc, found) : null, steps };
  };
  const [seen, see] = useState(() => fresh(views.get(key)));
  // What is typed doesn't move its row, or take it away, under your hands. When rows come and go elsewhere, such as when that is undone, the list is looked up again.
  const its = seen.steps === steps ? seen : fresh(seen.now);
  if (its !== seen) see(its);
  const view = its.now;
  const keep = (now: Arranged | null, steps: string) => {
    if (now) views.set(key, now);
    else views.delete(key);
    see({ now, steps });
  };
  /** Whether what was typed since would show other rows, or show them somewhere else. */
  const isOld = useMemo(() => !!view && String(arrange(tab, calc, { ...view, list: own ?? view.list }).rows) !== String(view.rows), [tab, calc, view, own]);
  return {
    view,
    isOld,
    /** Without anything to sort by or to leave out, all rows are where they are in the sheet, and then it gives nothing back. */
    setView(to: ListView | null): Arranged | null {
      const rules = to?.rules.filter(hasRule) ?? [];
      const now = to && (rules.length || to.sorts.length) ? arrange(tab, calc, { ...to, rules, list: own ?? to.list }) : null;
      keep(now, steps);
      return now;
    },
    /** Goes on with the same rows after these steps, which were done here. `next` is the tab after them. */
    follow(next: Tab, done: LineStep[], beside?: { row: number; isBehind: boolean }) {
      keep(done.reduce<Arranged | null>((v, step) => v && arrangedAfter(v, step, beside), view), JSON.stringify(next.steps ?? []));
    },
  };
}
