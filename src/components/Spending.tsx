import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { bankTransactions } from '../model/merchants';
import { Budget } from './Budget';
import { ConsciousSpending } from './Conscious';
import { MoneyFlow } from './MoneyFlow';
import { Subscriptions } from './Subscriptions';
import { Trends } from './Trends';
import { YearPage } from './YearPage';

type View = 'flow' | 'years' | 'budget' | 'csp' | 'regular' | 'page';

const TITLES: Record<View, string> = { flow: 'Where the money went', years: 'Spending over the years', budget: 'Spending against budget', csp: 'Conscious spending plan', regular: 'Subscriptions and bills', page: 'The year on one page' };

export function Spending({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const [view, setView] = useState<View>('flow');
  const txns = useMemo(() => bankTransactions(ledger), [ledger]);
  return (
    <div className="screen">
      <h1>{TITLES[view]}</h1>
      <div className="segmented tabs" role="tablist" aria-label="Spending views">
        <button role="tab" aria-selected={view === 'flow'} aria-pressed={view === 'flow'} onClick={() => setView('flow')}>Money flow</button>
        <button role="tab" aria-selected={view === 'years'} aria-pressed={view === 'years'} onClick={() => setView('years')}>Needs, wants and trends</button>
        <button role="tab" aria-selected={view === 'budget'} aria-pressed={view === 'budget'} onClick={() => setView('budget')}>Against budget</button>
        <button role="tab" aria-selected={view === 'csp'} aria-pressed={view === 'csp'} onClick={() => setView('csp')}>Conscious spending</button>
        <button role="tab" aria-selected={view === 'regular'} aria-pressed={view === 'regular'} onClick={() => setView('regular')}>Subscriptions</button>
        <button role="tab" aria-selected={view === 'page'} aria-pressed={view === 'page'} onClick={() => setView('page')}>Year on one page</button>
      </div>
      {view === 'flow' ? <MoneyFlow ledger={ledger} fmt={fmt} txns={txns} /> : view === 'years' ? <Trends ledger={ledger} txns={txns} fmt={fmt} /> : view === 'budget' ? <Budget ledger={ledger} txns={txns} fmt={fmt} /> : view === 'csp' ? <ConsciousSpending ledger={ledger} fmt={fmt} /> : view === 'page' ? <YearPage ledger={ledger} txns={txns} fmt={fmt} /> : <Subscriptions ledger={ledger} txns={txns} fmt={fmt} />}
    </div>
  );
}
