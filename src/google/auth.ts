/**
 * Google sign-in using Google Identity Services (token model).
 *
 * - Asks only for read-only access to spreadsheets.
 * - The access token lives in memory only (never localStorage) and expires
 *   after about an hour; Google re-issues it silently while you are signed in.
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

let token: { value: string; expiresAt: number } | null = null;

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
  return import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
}

/** Returns a valid access token, prompting the user to sign in if needed. */
export async function getAccessToken(interactive = true): Promise<string> {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  const id = clientId();
  if (!id) throw new Error('Google sign-in is not configured (VITE_GOOGLE_CLIENT_ID is empty).');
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
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e.message || e.type)),
    });
    client.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
}

export function signOut(): void {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value);
  token = null;
}
