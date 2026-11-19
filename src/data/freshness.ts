/**
 * Decides when the app reads the sheet again, and when it needs to ask for
 * Google sign-in. Reading the sheet is the only thing that needs Google; an app
 * update never does.
 *
 *  - A copy younger than AUTO_REFRESH_AFTER is shown as it is: nothing is read.
 *  - An older copy is read again quietly, but only while a Google token is
 *    still valid (no popup).
 *  - Without a token, the saved copy keeps showing. Only once it is older than
 *    NUDGE_AFTER does a gentle "get the latest" note appear; sign-in itself
 *    always waits for a tap.
 *  - With no copy at all there is nothing to show, so sign-in is needed.
 */
export const AUTO_REFRESH_AFTER_MS = 60 * 60 * 1000;
export const NUDGE_AFTER_MS = 12 * 60 * 60 * 1000;

export type RefreshPlan =
  /** Read the sheet now, without a popup. */
  | 'refresh'
  /** No copy on this device: ask for sign-in. */
  | 'needs-signin'
  /** Keep showing the copy, with a note that it is old and how to update it. */
  | 'stale'
  /** Nothing to do. */
  | 'none';

export interface CopyState {
  /** True when a copy of the sheet is already showing. */
  hasCopy: boolean;
  /** How old that copy is, in milliseconds. */
  ageMs: number;
  /** True when a Google token is ready, so reading the sheet needs no popup. */
  tokenValid: boolean;
  /** True when the copy was saved by an earlier version of the app. */
  olderVersion?: boolean;
}

export function planRefresh({ hasCopy, ageMs, tokenValid, olderVersion = false }: CopyState): RefreshPlan {
  if (!hasCopy) return tokenValid ? 'refresh' : 'needs-signin';
  const due = olderVersion || ageMs >= AUTO_REFRESH_AFTER_MS;
  if (!due) return 'none';
  if (tokenValid) return 'refresh';
  return ageMs >= NUDGE_AFTER_MS ? 'stale' : 'none';
}

/** "just now", "25 min ago", "3 hours ago", "yesterday", "4 days ago". */
export function ageText(ageMs: number): string {
  const min = Math.floor(Math.max(0, ageMs) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
