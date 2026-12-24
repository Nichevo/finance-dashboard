import { useEffect, useState } from 'react';
import type { FileInfo, FoundFolder } from '../files/computer';
import { plural, when } from './format';
import { Mark } from './parts';
import { messageOf, type Session, type State } from './session';

const parent = (path: string) => path.replace(/[\\/][^\\/]+[\\/]?$/, '');

/** The first time on this PC: where the master file goes, a copy of the Google sheet, and the statement folders. */
export function Welcome({ state, session }: { state: State; session: Session }) {
  const pc = session.computer;
  const [folder, setFolder] = useState(state.settings?.folder ?? '');
  const [hasBook, setHasBook] = useState(false);
  const [folders, setFolders] = useState<(FoundFolder & { use: boolean })[]>([]);
  const [searching, setSearching] = useState(true);
  const [sheet, setSheet] = useState<FileInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void (async () => {
      const [dropbox, downloads] = await Promise.all([pc.dropbox().catch(() => null), pc.downloads().catch(() => [])]);
      if (gone) return;
      setSheet((s) => s ?? downloads[0] ?? null);
      if (dropbox) {
        const found = await pc.findStatements(dropbox).catch(() => []);
        if (gone) return;
        setFolders(found.map((f) => ({ ...f, use: true })));
        // Next to the statement folders is a good place for the master file.
        setFolder((f) => f || (found[0] ? parent(found[0].path) : dropbox));
      }
      setSearching(false);
    })();
    return () => {
      gone = true;
    };
  }, [pc]);

  useEffect(() => {
    let gone = false;
    if (folder) void pc.stamp(folder).then((s) => !gone && setHasBook(!!s), () => !gone && setHasBook(false));
    return () => {
      gone = true;
    };
  }, [pc, folder]);

  const addFolder = async () => {
    const path = await pc.chooseFolder('Choose a folder with bank statements', folder);
    if (!path) return;
    const found = await pc.findStatements(path).catch(() => []);
    const more = found.length ? found : [{ path, files: 0, newest: 0 }];
    setFolders((had) => [...had, ...more.filter((m) => !had.some((h) => h.path === m.path)).map((m) => ({ ...m, use: true }))]);
  };

  const start = async () => {
    setProblem(null);
    try {
      await session.begin({ folder, statements: folders.filter((f) => f.use).map((f) => f.path) }, sheet);
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  return (
    <main className="welcome">
      <h1>Set up your finance tool</h1>
      <p className="muted">Three things to choose, once for each PC. Nothing leaves this PC, apart from what Dropbox syncs for you.</p>
      {state.why && <div className="notice warn">{state.why}</div>}

      <section className="card">
        <h2>1. Where your master file is kept</h2>
        <p className="path">{folder || (searching ? 'Looking for your Dropbox folder…' : 'No folder chosen yet')}</p>
        {hasBook && <Mark ok>There is a master file here already. The tool opens it.</Mark>}
        <div className="actions">
          <button
            onClick={async () => {
              const f = await pc.chooseFolder('Choose a folder for the master file', folder);
              if (f) setFolder(f);
            }}
          >
            {folder ? 'Choose another folder' : 'Choose a folder'}
          </button>
        </div>
      </section>

      {!hasBook && (
        <section className="card">
          <h2>2. A copy of your Google sheet</h2>
          <p>
            In Google Sheets, choose <strong>File</strong>, <strong>Download</strong>, <strong>Microsoft Excel (.xlsx)</strong>. Your rows, categories, forecasts and holdings come from it. The sheet itself isn’t changed.
          </p>
          {sheet ? (
            <p className="path">
              {sheet.name} <small className="muted">saved {when(sheet.modified)}</small>
            </p>
          ) : (
            <p className="muted">No spreadsheet in your Downloads folder yet.</p>
          )}
          <div className="actions">
            <button
              onClick={async () => {
                const f = await pc.chooseFile('Choose a copy of your Google sheet', 'spreadsheet');
                if (f) setSheet(f);
              }}
            >
              {sheet ? 'Choose another file' : 'Choose the file'}
            </button>
            <button className="plain" onClick={() => void pc.downloads().then((d) => d[0] && setSheet(d[0]))}>
              Look in Downloads again
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <h2>{hasBook ? '2' : '3'}. Where you save your bank statements</h2>
        {searching && <p className="muted">Looking for statement files…</p>}
        <ul className="folders">
          {folders.map((f) => (
            <li key={f.path}>
              <label>
                <input type="checkbox" checked={f.use} onChange={(e) => setFolders((all) => all.map((x) => (x.path === f.path ? { ...x, use: e.target.checked } : x)))} />
                <span>
                  <span className="path">{f.path}</span>
                  <small className="muted">{f.files ? `${plural(f.files, 'statement file')}, the newest saved ${when(f.newest)}` : 'No statement files yet'}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!searching && !folders.length && <p className="muted">No statement files were found by themselves.</p>}
        <div className="actions">
          <button onClick={() => void addFolder()}>Add a folder</button>
        </div>
      </section>

      {problem && (
        <div className="notice warn" role="alert">
          {problem}
        </div>
      )}
      <div className="actions start">
        <button className="primary big" disabled={!folder || (!hasBook && !sheet) || !!state.busy} onClick={() => void start()}>
          {state.busy ?? 'Start'}
        </button>
      </div>
    </main>
  );
}
