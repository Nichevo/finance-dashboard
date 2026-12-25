/** Another workbook that the app reads, such as the one with your investments: its tabs, one at a time. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { isNewer, pricesFor } from '../model/googlePrices';
import { awayIn, putAway } from '../model/resets';
import { calcOf } from '../model/tabCalc';
import { NO_NAMES } from '../model/variables';
import { inside, workbookIn } from '../model/workbooks';
import type { Session, State } from './session';
import { readOver, useSaved } from './tableView';
import { NewTab, TabMenu } from './TabMenu';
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
  const market = useMemo(() => pricesFor(its, prices), [its, prices]);
  const calc = useMemo(() => calcOf(book, session.time(), undefined, undefined, market), [book, session, market]);
  const away = useMemo(() => awayIn(book, null), [book]);
  const seen = its.tabs.filter((t) => view.away || !away.has(t.name));
  const nth = useRef(0);
  const tab = seen.find((t) => t.name === view.tab) ?? seen[Math.min(nth.current, seen.length - 1)] ?? its.tabs[0];
  // When it is gone, or got another name, the one in its place is the next to look at.
  useLayoutEffect(() => {
    nth.current = Math.max(0, seen.indexOf(tab));
  });
  const onOpen = (name?: string) => setView({ tab: name ?? '' });
  const isAway = away.has(tab.name);
  return (
    <div className="screen planning other-tabs">
      <header className="screen-head">
        <h1>{title}</h1>
        <TabNames
          all={its.tabs}
          away={away}
          open={tab}
          isWhole={view.away}
          onOpen={setView}
          menu={<TabMenu book={book} session={keeper} tab={tab} onOpen={onOpen} isAway={isAway} />}
          add={<NewTab book={book} session={keeper} after={tab.name} onOpen={onOpen} />}
        />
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
        about={isAway && <Away tab={tab} book={book} onBack={() => keeper.plan((b) => putAway(b, tab.name, false), `bringing back ${tab.name}`, `${tab.name} is back in the list.`)} />}
        above={null}
        called={NO_NAMES}
        only={null}
        marks={null}
        within={{ key: id, ...(prices && isNewer(prices, its) ? { prices: prices.saved } : {}) }}
      />
    </div>
  );
}
