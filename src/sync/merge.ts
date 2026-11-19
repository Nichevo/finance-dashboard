/**
 * Three-way merge of the per-device stores (saved scenarios, ticks, what-if
 * settings) for syncing between devices. Pure functions.
 *
 * Each store is a JSON string (or null when absent). `base` is what both sides
 * had at the last sync. A side that changed since then wins; when both
 * changed, lists of items with an `id` and plain objects are merged item by
 * item (a deletion on either side sticks), and anything else keeps this
 * device's value.
 */

/** The localStorage keys that are synced. Device-only things (Google token, sheet ID, offline copy) never are. */
export const SYNCED_KEYS = [
  'dashboard.scenarios.v1',
  'dashboard.ticks.v1',
  'dashboard.whatif.v1',
  'dashboard.jobloss.v1',
  'dashboard.csp.whatif.v1',
  'dashboard.afford.v1',
  'dashboard.assets.whatif.v1',
  'dashboard.assets.groups.v1',
] as const;

export type Store = Record<string, string | null>;

export interface MergeResult {
  /** The merged value of every key. */
  merged: Store;
  /** Keys whose local value has to change. */
  localChanged: string[];
  /** True when the remote copy has to be written. */
  remoteChanged: boolean;
}

const parse = (s: string | null): unknown => {
  if (s == null) return undefined;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return undefined;
  }
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isIdList = (x: unknown): x is { id: string }[] =>
  Array.isArray(x) && x.every((i) => isObj(i) && typeof i.id === 'string');

function mergeEntries(base: Map<string, unknown>, local: Map<string, unknown>, remote: Map<string, unknown>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const keys = new Set([...local.keys(), ...remote.keys()]);
  for (const k of keys) {
    const b = base.get(k), l = local.get(k), r = remote.get(k);
    const lChanged = !same(l, b), rChanged = !same(r, b);
    const v = lChanged || !rChanged ? l : r;
    // Missing on the side that changed it = deleted there.
    if (v !== undefined) out.set(k, v);
  }
  return out;
}

export function mergeValue(base: string | null, local: string | null, remote: string | null): string | null {
  if (local === remote) return local;
  if (local === base) return remote;
  if (remote === base) return local;
  const b = parse(base), l = parse(local), r = parse(remote);
  if (isIdList(l) && isIdList(r)) {
    const toMap = (xs: { id: string }[]) => new Map(xs.map((x) => [x.id, x as unknown]));
    const merged = mergeEntries(toMap(isIdList(b) ? b : []), toMap(l), toMap(r));
    // Keep this device's order, then the other device's new items.
    const order = [...l.map((x) => x.id), ...r.map((x) => x.id).filter((id) => !l.some((x) => x.id === id))];
    return JSON.stringify(order.filter((id) => merged.has(id)).map((id) => merged.get(id)));
  }
  if (isObj(l) && isObj(r)) {
    const toMap = (o: Record<string, unknown>) => new Map(Object.entries(o));
    return JSON.stringify(Object.fromEntries(mergeEntries(toMap(isObj(b) ? b : {}), toMap(l), toMap(r))));
  }
  return local;
}

export function mergeStores(base: Store, local: Store, remote: Store, keys: readonly string[] = SYNCED_KEYS): MergeResult {
  const merged: Store = {};
  const localChanged: string[] = [];
  let remoteChanged = false;
  for (const k of keys) {
    const l = local[k] ?? null, r = remote[k] ?? null;
    const m = mergeValue(base[k] ?? null, l, r);
    merged[k] = m;
    if (m !== l) localChanged.push(k);
    if (m !== r) remoteChanged = true;
  }
  return { merged, localChanged, remoteChanged };
}
