import type { Session, State } from './session';
import { version } from '../../package.json';

/** Where everything is kept, and which folders are searched for statements. */
export function Settings({ state, session }: { state: State; session: Session }) {
  const settings = state.settings!;
  const add = async () => {
    const path = await session.computer.chooseFolder('Choose a folder with bank statements', settings.statements[0] ?? settings.folder);
    if (path && !settings.statements.includes(path)) await session.useFolders([...settings.statements, path]);
  };
  return (
    <div className="screen settings">
      <header className="screen-head">
        <h1>Files and folders</h1>
      </header>
      <section className="card">
        <h2>Your master file</h2>
        <p className="path">{settings.folder}\Finance master.json</p>
        <p className="muted">It is saved a second after every change. The version from the start of each day is kept in the backups folder next to it.</p>
      </section>
      <section className="card">
        <h2>Statement folders</h2>
        <p className="muted">The tool looks here for new files when it opens and when you come back to it. It never changes them.</p>
        <ul className="folders">
          {settings.statements.map((f) => (
            <li key={f}>
              <span className="path">{f}</span>
              <button className="link small" onClick={() => void session.useFolders(settings.statements.filter((x) => x !== f))}>
                Stop looking here
              </button>
            </li>
          ))}
        </ul>
        <div className="actions">
          <button onClick={() => void add()}>Add a folder</button>
        </div>
      </section>
      <p className="muted small">Version {version}</p>
    </div>
  );
}
