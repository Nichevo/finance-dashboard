/**
 * Google sign-in using Google Identity Services (token model).
 *
 * - Asks only for read-only access to spreadsheets.
 * - The access token is read-only and expires after about an hour. It is kept
 *   in this device's localStorage until then, so reopening or reloading the app
 *   within the hour doesn't open Google's sign-in popup again. Sign out clears it.
 * - No client secret exists in a browser app; the client ID is not secret.
 */
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const GIS_SRC = 'https://accounts.google.com/gsi/client';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(opts?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

const TOKEN_KEY = 'dashboard.gtoken.v1';

let token: { value: string; expiresAt: number } | null = readStored();

function readStored(): { value: string; expiresAt: number } | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as { value?: unknown; expiresAt?: unknown } | null;
    if (t && typeof t.value === 'string' && typeof t.expiresAt === 'number' && Date.now() < t.expiresAt) {
      return { value: t.value, expiresAt: t.expiresAt };
    }
  } catch {
    /* storage unavailable */
  }
  return null;
}

function store(t: { value: string; expiresAt: number } | null): void {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: the token lasts for this page only */
  }
}

/** True when a token is ready, so reading the sheet won't open Google's popup. */
export function hasValidToken(): boolean {
  return !!token && Date.now() < token.expiresAt - 60_000;
}

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(s);
  });
}

export function clientId(): string {
  return cleanClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '');
}

/** Drops spaces, line breaks and quotes that easily come along when pasting the ID into a host setting. */
export function cleanClientId(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

/** Returns a valid access token, prompting the user to sign in if needed. */
export async function getAccessToken(interactive = true): Promise<string> {
  if (hasValidToken()) return token!.value;
  const id = clientId();
  if (!id) throw new Error('Google sign-in is not configured (VITE_GOOGLE_CLIENT_ID is empty).');
  if (!/\.apps\.googleusercontent\.com$/.test(id)) {
    throw new Error("Google sign-in is misconfigured: VITE_GOOGLE_CLIENT_ID in Cloudflare should end in .apps.googleusercontent.com.");
  }
  await loadScript();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: id,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new Error(r.error_description || r.error || 'Sign-in failed.'));
          return;
        }
        token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
        store(token);
        resolve(r.access_token);
      },
      // The person closed Google's window or it couldn't open: not an error worth showing.
      error_callback: (e) => reject(Object.assign(new Error(e.message || e.type), { code: e.type })),
    });
    client.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
}

/** True when the error only means Google's window was closed or blocked. */
export function isPopupDismissed(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === 'popup_closed' || code === 'popup_failed_to_open';
}

export function signOut(): void {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value);
  token = null;
  store(null);
}

/** Forgets the token after Google rejects it (for example, access was revoked). */
export function dropToken(): void {
  token = null;
  store(null);
}
