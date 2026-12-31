import { AkahuCard } from './AkahuCard';
import { AppCopyCard } from './AppCopyCard';
import { BackupsButton } from './Backups';
import { dayLabel } from '../model/dates';
import { plural, when } from './format';
import { LeadCard } from './GoogleApart';
import { Mark } from './parts';
import type { Session, State } from './session';
import { VersionCard } from './VersionCard';

/** Where everything is kept, and which folders are searched for statements. */
export function Settings({ state, session, toAppSettings, toGoogle }: { state: State; session: Session; toGoogle: () => void; toAppSettings: () => void }) {
  const { copy, spare } = state;
  const settings = state.settings!;
  const add = async () => {
    const path = await session.computer.chooseFolder('Choose a folder with bank statements', settings.statements[0] ?? settings.folder);
    if (path && !settings.statements.includes(path)) await session.useFolders([...settings.statements, path]);
  };
  return (
    <div className="screen settings">
      <header className="screen-head">
        <h1>Settings</h1>
      </header>
      <VersionCard state={state} session={session} />
      <section className="card">
        <h2>Your master file</h2>
        <p className="path">{settings.folder}\Finance master.json</p>
        <p className="muted">It is saved a second after every change. The version from the start of each day is kept in the backups folder next to it.</p>
        <div className="actions">
          <BackupsButton session={session} />
        </div>
      </section>
      <section className="card">
        <h2>Your spreadsheet copy</h2>
        <p className="path">
          {settings.folder}\{copy.name}
        </p>
        {copy.more.map((name) => (
          <p key={name} className="path">
            {settings.folder}\{name}
          </p>
        ))}
        <p className="muted">
          Everything in here as a normal spreadsheet: every bank row, your planning table with what is behind it, and your holdings, with their totals and forecasts as simple formulas. It opens in LibreOffice, Excel and Google Sheets, so you can always carry on without this tool. After a change it is made again
          when you leave or close the tool. If you change it yourself, it stays as it is and the next copy gets another name.
        </p>
        <div className="actions">
          <button onClick={() => void session.checkCopy()}>Bring it up to date</button>
          {copy.why ? (
            <Mark ok={false}>{copy.why} The tool tries again when you leave it.</Mark>
          ) : (
            copy.at && <Mark ok>Up to date, checked {when(copy.at)}</Mark>
          )}
        </div>
      </section>
      <section className="card">
        <h2>Your spare backup</h2>
        {settings.spare && <p className="path">{settings.spare}</p>}
        <p className="muted">
          A copy in another place, such as a NAS, for when something happens to this PC or to the folder above. It gets your master file as it was at the end of each day, and the newest spreadsheet copy. The last 30 days are kept, and the first one of every month. They are in the list of
          earlier versions too.
        </p>
        <div className="actions">
          {settings.spare ? (
            <>
              <button disabled={spare.busy} onClick={() => void session.keepSpare(true)}>
                Make it now
              </button>
              <button onClick={() => void session.chooseSpare()}>Another folder</button>
              <button className="link small" onClick={() => void session.useSpare(null)}>
                Stop making it
              </button>
              {spare.busy ? (
                <span className="muted">Making it…</span>
              ) : spare.why ? (
                <Mark ok={false}>
                  {spare.why} {settings.spared ? `The last one was made ${when(settings.spared)}.` : 'There is none yet.'} The tool keeps trying.
                </Mark>
              ) : (
                spare.kept &&
                settings.spared && (
                  <Mark ok>
                    {dayLabel(spare.kept.day)} is there, checked {when(settings.spared)}. {plural(spare.kept.days, 'day')} so far.
                  </Mark>
                )
              )}
            </>
          ) : (
            <button onClick={() => void session.chooseSpare()}>Choose a folder</button>
          )}
        </div>
      </section>
      <LeadCard book={state.book} session={session} toGoogle={toGoogle} />
      <AppCopyCard state={state} session={session} toSettings={toAppSettings} />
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
      <AkahuCard state={state} session={session} />
    </div>
  );
}
