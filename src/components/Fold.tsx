/**
 * Cards that start closed but show a one-line summary, remember whether you keep them open
 * (per device), and on wider screens pick a width: narrow (one column), wide (two) or expanded
 * to the full row. Plus Help: a long explanation behind an ⓘ button.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type FoldSize = 'narrow' | 'wide' | 'full';
type Saved = Record<string, { open?: boolean; big?: boolean }>;

const KEY = 'fd.folds.v1';
function load(): Saved {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved; } catch { return {}; }
}
function save(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* kept for this visit only */ }
}

/** Open and expanded state for a group of folds, kept in this browser. */
export function useFolds() {
  const [s, setS] = useState<Saved>(load);
  // Start from what's saved now, so two groups of folds on one page don't undo each other's changes.
  const update = useCallback((f: (old: Saved) => Saved) => setS(() => { const next = f(load()); save(next); return next; }), []);
  return {
    isOpen: (id: string) => !!s[id]?.open,
    isBig: (id: string) => !!s[id]?.big,
    setOpen: (id: string, open: boolean) => update((o) => ({ ...o, [id]: { ...o[id], open } })),
    setBig: (id: string, big: boolean) => update((o) => ({ ...o, [id]: { ...o[id], big } })),
    setAll: (ids: string[], open: boolean) => update((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, { ...o[id], open }])) })),
  };
}
export type Folds = ReturnType<typeof useFolds>;

/** A card in the extras grid. `summary` shows under the title, open or closed; contents load when it opens. */
export function Fold({ id, folds, title, summary, size = 'narrow', onOpen, hidden, children }: {
  id: string; folds: Folds; title: string; summary?: string; size?: FoldSize; onOpen?: () => void; hidden?: boolean; children: (open: boolean) => ReactNode;
}) {
  const open = folds.isOpen(id);
  const big = folds.isBig(id);
  const opened = useRef(false);
  useEffect(() => { if (open && !opened.current) { opened.current = true; onOpen?.(); } if (!open) opened.current = false; }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <details className={`extra-card size-${!open ? 'narrow' : big ? 'full' : size}`} open={open} hidden={hidden} data-jump={title} data-sum={summary || undefined}
      onToggle={(e) => { const o = (e.target as HTMLDetailsElement).open; if (o !== open) folds.setOpen(id, o); }}>
      <summary>
        <span className="fold-title">{title}{summary ? <small className="fold-sum">{summary}</small> : null}</span>
        {open && size !== 'full' && (
          <button type="button" className="fold-grow" aria-pressed={big} title={big ? 'Back to its usual width' : 'Use the full width'}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); folds.setBig(id, !big); }}>
            {big ? 'Smaller' : 'Expand'}
          </button>
        )}
      </summary>
      {children(open)}
    </details>
  );
}

/**
 * A card that is always open (no folding): same props as Fold so cards can switch between them.
 * `onOpen` runs the first time it is shown, so its figures still load only when needed.
 */
export function Block({ title, summary, size = 'narrow', onOpen, hidden, children }: {
  id?: string; title: string; summary?: string; size?: FoldSize; onOpen?: () => void; hidden?: boolean; children: (open: boolean) => ReactNode;
}) {
  const shown = useRef(false);
  useEffect(() => { if (!hidden && !shown.current) { shown.current = true; onOpen?.(); } }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className={`extra-card open-card size-${size}`} hidden={hidden} data-jump={title}>
      <h3 className="open-card-title">{title}{summary ? <small className="fold-sum">{summary}</small> : null}</h3>
      {children(!hidden)}
    </section>
  );
}

/** Open all / Close all for a group of folds. */
export function FoldTools({ ids, folds }: { ids: string[]; folds: Folds }) {
  const n = ids.filter((id) => folds.isOpen(id)).length;
  return (
    <div className="fold-tools small">
      <span className="muted">{ids.length} cards · {n} open</span>
      <span>
        <button type="button" className="linkish" onClick={() => folds.setAll(ids, true)} disabled={n === ids.length}>Open all</button>
        {' · '}
        <button type="button" className="linkish" onClick={() => folds.setAll(ids, false)} disabled={n === 0}>Close all</button>
      </span>
    </div>
  );
}

/** A long explanation behind an ⓘ button; `label` stays visible. */
export function Help({ children, label = 'How this works' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="help">
      <button type="button" className="help-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="help-i" aria-hidden="true">i</span>{label}
      </button>
      {open && <div className="muted small help-text">{children}</div>}
    </div>
  );
}
