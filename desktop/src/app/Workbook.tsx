/** Another workbook that the app reads, such as the one with your investments: its tabs, one at a time. */
import { useEffect, useMemo } from 'react';
import { pricesIn } from '../model/googlePrices';
import { awayIn, putAway } from '../model/resets';
import { calcOf } from '../model/tabCalc';
import { NO_NAMES } from '../model/variables';
import { inside, workbookIn } from '../model/workbooks';
import type { Session, State } from './session';
import { readOver, useSaved } from './tableView';
import { Away, OneTab, TabNames } from './Tabs';

interface View {
  tab: string;
  size: number;
  /** Whether the tabs that were put away are in the list as well. */
  away: boolean;
}
const readView = readOver<View>({ tab: '', size: 1, away: false });

export function WorkbookScreen({ state, session, id, title }: { state: State; session: Session; id: string; title: string }) {
  const [view, setView] = useSaved(`workbook ${id}`, readView);
  const its = workbookIn(state.book, id)!;
  const book = useMemo(() => inside(state.book, id)!, [its]); // eslint-disable-line react-hooks/exhaustive-deps
  const keeper = useMemo(() => session.inside(id), [session, id]);
  const { prices } = state;
  // MarketMonitor can have saved newer ones since.
  useEffect(() => void session.price(), [session]);
  const priceOf = useMemo(() => pricesIn(its, prices), [its, prices]);
  const calc = useMemo(() => calcOf(book, session.time(), undefined, undefined, priceOf), [book, session, priceOf]);
  const away = useMemo(() => awayIn(book, null), [book]);
  const seen = its.tabs.filter((t) => view.away || !away.has(t.name));
  const tab = seen.find((t) => t.name === view.tab) ?? seen[0] ?? its.tabs[0];
  const isAway = away.has(tab.name);
  return (
    <div className="screen planning other-tabs">
      <header className="screen-head">
        <h1>{title}</h1>
        <TabNames all={its.tabs} away={away} open={tab} isWhole={view.away} onOpen={setView} />
      </header>
      <OneTab
        key={tab.name}
        tab={tab}
        plan={null}
        tabs={its.tabs}
        calc={calc}
        session={keeper}
        size={view.size}
        onSize={(size) => setView({ size })}
        graphs={() => null}
        about={<Away tab={tab} book={book} isAway={isAway} onPut={(isOut) => keeper.plan((b) => putAway(b, tab.name, isOut), `${isOut ? 'putting away' : 'bringing back'} ${tab.name}`, isOut ? `Put ${tab.name} away. Formulas that look at it keep working.` : `${tab.name} is back in the list.`)} />}
        above={null}
        called={NO_NAMES}
        only={null}
        marks={null}
        within={{ key: id, ...(priceOf ? { prices: prices!.saved } : {}) }}
      />
    </div>
  );
}
