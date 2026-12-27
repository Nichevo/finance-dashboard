/**
 * Dropbox sync of the per-device stores (saved scenarios, ticks, what-if
 * settings), so every device shows the same ones. The sheet stays read-only.
 *
 * - The Dropbox app uses "App folder" access, so it can only see its own
 *   folder (Apps/<app name>/), and nothing else in the Dropbox.
 * - Sign-in is OAuth with PKCE and no client secret. The app key comes from
 *   the host's VITE_DROPBOX_APP_KEY (never committed). The sign-in page shows a
 *   code to paste back into the app, so no redirect address has to be set up
 *   and it works the same in an installed app.
 * - The refresh token is kept in this device's localStorage; Disconnect
 *   revokes it. Only the stores in SYNCED_KEYS are written to Dropbox: never
 *   sheet data, the sheet ID or the Google token.
 * - The Finance Tool can leave its locked copy in the same folder. The app
 *   only reads that file. What you type for the tool goes into a locked file
 *   of this device, next to it.
 */
import type { Store } from './merge';
import { mergeStores, SYNCED_KEYS } from './merge';

const AUTH_KEY = 'dashboard.dropbox.v1';
const PENDING_KEY = 'dashboard.dropbox.pkce.v1';
const BASE_KEY = 'dashboard.sync.base.v1';
const FILE = '/sync.json';

interface Auth {
  refresh: string;
  access?: string;
  expiresAt?: number;
  lastSync?: string;
}

export const appKey = (): string => (import.meta.env.VITE_DROPBOX_APP_KEY ?? '').trim();

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
function write(key: string, v: unknown): void {
  try {
    if (v == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

export const isConnected = () => !!read<Auth>(AUTH_KEY)?.refresh;
export const lastSync = () => read<Auth>(AUTH_KEY)?.lastSync ?? null;

function b64url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Starts sign-in: returns the Dropbox page to open; it shows a code to paste into finishConnect. */
export async function startConnect(): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  write(PENDING_KEY, verifier);
  const q = new URLSearchParams({
    client_id: appKey(),
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    token_access_type: 'offline',
  });
  return `https://www.dropbox.com/oauth2/authorize?${q}`;
}

async function tokenCall(body: Record<string, string>): Promise<{ access_token: string; expires_in: number; refresh_token?: string }> {
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, client_id: appKey() }),
  });
  if (!r.ok) throw new Error(`Dropbox sign-in failed (${r.status}).`);
  return r.json() as Promise<{ access_token: string; expires_in: number; refresh_token?: string }>;
}

export async function finishConnect(code: string): Promise<void> {
  const verifier = read<string>(PENDING_KEY);
  if (!verifier) throw new Error('Start the Dropbox sign-in again.');
  const t = await tokenCall({ code: code.trim(), grant_type: 'authorization_code', code_verifier: verifier });
  if (!t.refresh_token) throw new Error('Dropbox did not give a lasting sign-in.');
  write(PENDING_KEY, null);
  write(AUTH_KEY, { refresh: t.refresh_token, access: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 } satisfies Auth);
}

async function accessToken(): Promise<string> {
  const a = read<Auth>(AUTH_KEY);
  if (!a?.refresh) throw new Error('Not connected to Dropbox.');
  if (a.access && a.expiresAt && Date.now() < a.expiresAt - 60_000) return a.access;
  const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: a.refresh });
  write(AUTH_KEY, { ...a, access: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

export async function disconnect(): Promise<void> {
  const a = read<Auth>(AUTH_KEY);
  write(AUTH_KEY, null);
  write(BASE_KEY, null);
  if (a?.access) {
    await fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: `Bearer ${a.access}` } }).catch(() => undefined);
  }
}

/** A file in the app's folder, or null when it isn't there. */
async function get(token: string, path: string): Promise<Response | null> {
  const r = await fetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Dropbox-API-Arg': JSON.stringify({ path }) },
  });
  if (r.status === 409) return null;
  if (!r.ok) throw new Error(`Couldn't read from Dropbox (${r.status}).`);
  return r;
}

async function download(token: string): Promise<Store> {
  const body = (await (await get(token, FILE))?.json()) as { stores?: Store } | undefined;
  return body?.stores ?? {};
}

export async function readFile(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const r = await get(await accessToken(), `/${name}`);
  return r && new Uint8Array(await r.arrayBuffer());
}

async function put(token: string, path: string, body: BodyInit): Promise<void> {
  const r = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({ path, mode: 'overwrite', mute: true }),
    },
    body,
  });
  if (!r.ok) throw new Error(`Couldn't write to Dropbox (${r.status}).`);
}

const upload = (token: string, stores: Store) => put(token, FILE, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), stores }));

/** Only for what is locked: see `sync/entries.ts`. */
export async function writeFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  await put(await accessToken(), `/${name}`, bytes);
}

function localStores(): Store {
  const out: Store = {};
  for (const k of SYNCED_KEYS) {
    try {
      out[k] = localStorage.getItem(k);
    } catch {
      out[k] = null;
    }
  }
  return out;
}

/** Merges this device with Dropbox. Returns true when anything on this device changed (screens should re-read). */
export async function syncNow(): Promise<boolean> {
  const token = await accessToken();
  const remote = await download(token);
  const local = localStores();
  const base = read<Store>(BASE_KEY) ?? {};
  const m = mergeStores(base, local, remote);
  for (const k of m.localChanged) {
    try {
      const v = m.merged[k];
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  }
  if (m.remoteChanged) await upload(token, m.merged);
  write(BASE_KEY, m.merged);
  const a = read<Auth>(AUTH_KEY);
  if (a) write(AUTH_KEY, { ...a, lastSync: new Date().toISOString() });
  return m.localChanged.length > 0;
}
