import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { readReference } from '../model/reference';
import type { Settings } from '../settings';
import { AssetsPage, MethodPage, PartnerPage, ReferencePage, UpcomingPage } from './Extras';
import { SettingsPanel } from './SettingsPanel';
import { SyncPanel } from './SyncPanel';
import { ToolPanel } from './ToolPanel';
import { VersionPanel } from './VersionPanel';
import { isConnected } from '../sync/dropbox';
import { TaxPage } from './Tax';
import { readTax } from '../model/tax';

type Page = '' | 'tax' | 'partner' | 'assets' | 'upcoming' | 'reference' | 'method';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onForget: () => void;
  onClearOffline: () => void;
  offlineNote: string;
  onStatus: () => void;
  onSync: () => Promise<void>;
  onRead: () => void;
  ledger: Ledger | null;
  fmt: Fmt | null;
}

export function More({ settings, onChange, onForget, onClearOffline, offlineNote, onStatus, onSync, onRead, ledger, fmt }: Props) {
  const [page, setPage] = useState<Page>('');
  const [connected, setConnected] = useState(isConnected);
  const refs = useMemo(() => readReference(ledger?.data.datasets?.reference), [ledger]);
  const partner = ledger?.data.config.settings.partner_label || 'Partner';
  const open = (p: Page) => {
    setPage(p);
    window.scrollTo(0, 0);
  };
  const TITLES: Record<Page, string> = { '': 'More', tax: 'Tax', partner, assets: 'Home assets', upcoming: 'Coming up', reference: 'Reference figures', method: "How it's worked out" };

  if (page) {
    return (
      <div className="screen">
        <button className="ghost small back" onClick={() => open('')}>← More</button>
        <h1>{TITLES[page]}</h1>
        {page === 'method' && <MethodPage />}
        {page === 'reference' && <ReferencePage refs={refs} />}
        {ledger && fmt && page === 'tax' && <TaxPage ledger={ledger} refs={refs} fmt={fmt} years={readTax(ledger.data.datasets?.tax, ledger.data.config)} />}
        {ledger && fmt && page === 'partner' && <PartnerPage ledger={ledger} refs={refs} fmt={fmt} />}
        {ledger && fmt && page === 'assets' && <AssetsPage ledger={ledger} fmt={fmt} />}
        {ledger && fmt && page === 'upcoming' && <UpcomingPage ledger={ledger} fmt={fmt} />}
        {!ledger && page !== 'method' && page !== 'reference' && <p className="muted">Load your sheet first.</p>}
      </div>
    );
  }

  return (
    <div className="screen">
      <h1>More</h1>
      <button className="link-card" onClick={onStatus}>
        <strong>Status and checklist</strong>
        <span>What to update in the sheet this month, what's missing, and what's planned.</span>
      </button>
      <div className="links">
        <button className="link-card" onClick={() => open('tax')}><strong>Tax</strong><span>What to collect for this tax year, what's in, past years and how it works.</span></button>
        <button className="link-card" onClick={() => open('partner')}><strong>{partner}</strong><span>Two people in the plan: food, income, costs and fees.</span></button>
        <button className="link-card" onClick={() => open('assets')}><strong>Home assets</strong><span>What you own and how far through its expected life it is.</span></button>
        <button className="link-card" onClick={() => open('upcoming')}><strong>Coming up</strong><span>Planned one-offs in the next 24 months.</span></button>
        <button className="link-card" onClick={() => open('reference')}><strong>Reference figures</strong><span>Inflation, pension and retirement-fund figures, with sources.</span></button>
        <button className="link-card" onClick={() => open('method')}><strong>How it's worked out</strong><span>Method notes and known limits.</span></button>
      </div>
      <SettingsPanel settings={settings} onChange={onChange} onForget={onForget} />
      <SyncPanel onSync={onSync} connected={connected} setConnected={setConnected} />
      <ToolPanel settings={settings} onChange={onChange} connected={connected} onRead={onRead} />
      <section className="card">
        <h2>Offline copy</h2>
        <p className="muted">
          After each read, a copy of the numbers is kept on this device so the app opens without a connection.
          It never leaves the device.
        </p>
        <p className="muted small">{offlineNote}</p>
        <div className="row">
          <button className="ghost danger" onClick={onClearOffline}>Clear offline data</button>
        </div>
      </section>
      <VersionPanel />
    </div>
  );
}
