import type { ReactNode } from 'react';

export type Tab = 'home' | 'spending' | 'future' | 'investments' | 'more' | 'status' | 'enter';
type NavTab = Exclude<Tab, 'status' | 'enter'>;

const ICONS: Record<NavTab, ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  spending: <><path d="M3 6h7c4 0 4 12 8 12h3" /><path d="M3 18h7c2 0 3-3 4-6" /></>,
  future: <><path d="M3 20h18" /><path d="M5 16l5-5 4 3 6-7" /></>,
  investments: <><circle cx="12" cy="12" r="9" /><path d="M12 3v9l6 6" /></>,
  more: <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>,
};
const LABELS: Record<NavTab, string> = { home: 'Home', spending: 'Spending', future: 'Future', investments: 'Investments', more: 'More' };

export function Nav({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav className="nav" aria-label="Sections">
      {(Object.keys(LABELS) as NavTab[]).map((t) => (
        <button key={t} className="nav-item" aria-current={tab === t || (t === 'more' && tab === 'status') || (t === 'home' && tab === 'enter') ? 'page' : undefined} onClick={() => { onTab(t); window.scrollTo(0, 0); }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[t]}</svg>
          <span>{LABELS[t]}</span>
        </button>
      ))}
    </nav>
  );
}
