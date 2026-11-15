import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { bankTransactions } from '../model/merchants';
import { MoneyFlow } from './MoneyFlow';
import { Trends } from './Trends';

type View = 'flow' | 'years';

export function Spending({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
  const [view, setView] = useState<View>('flow');
  const txns = useMemo(() => bankTransactions(ledger), [ledger]);
  return (
    <div className="screen">
      <h1>{view === 'flow' ? 'Where the money went' : 'Spending over the years'}</h1>
      <div className="segmented tabs" role="tablist" aria-label="Spending views">
        <button role="tab" aria-selected={view === 'flow'} aria-pressed={view === 'flow'} onClick={() => setView('flow')}>Money flow</button>
        <button role="tab" aria-selected={view === 'years'} aria-pressed={view === 'years'} onClick={() => setView('years')}>Needs, wants and trends</button>
      </div>
      {view === 'flow' ? <MoneyFlow ledger={ledger} fmt={fmt} txns={txns} /> : <Trends ledger={ledger} txns={txns} fmt={fmt} />}
    </div>
  );
}
