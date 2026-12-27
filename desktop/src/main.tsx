import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { Guard } from './app/Guard';
import { Session } from './app/session';
import type { Computer } from './files/computer';
import './app/styles.css';

/** In a browser there are no files to work on, so it runs on made-up ones. */
async function computer(): Promise<Computer> {
  if ('__TAURI_INTERNALS__' in window) return (await import('./files/tauri')).tauriComputer();
  return (await import('./files/demo')).demoComputer({ hasPrices: true, copyToClipboard: (text) => navigator.clipboard.writeText(text) });
}

const session = new Session(await computer());
createRoot(document.getElementById('root')!).render(
  <Guard session={session} what="The tool">
    <App session={session} />
  </Guard>,
);
// Then the menu can say from the start when everything was synced.
void session.start().then(() => session.finish());
