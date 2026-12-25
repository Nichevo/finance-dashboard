/** What can be done with a whole tab: adding one, copying it, giving it another name, and taking it away. */
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Book } from '../model/book';
import { putAway } from '../model/resets';
import { addTab, copyTab, freeName, isFixed, LONGEST_NAME, missing, removeTab, renameTab, wrongTabName, type Missed } from '../model/tabList';
import type { Tab } from '../model/tabs';
import { list } from './format';
import { MenuButton, type Choice } from './Menu';
import { Dialog } from './parts';
import type { Keeper } from './session';

interface Props {
  book: Book;
  session: Keeper;
  /** Goes to this tab, or to the next one when it has no name. */
  onOpen: (tab?: string) => void;
}

/** Their buttons stand between the names of the tabs, and these are about the whole window. */
const overAll = (dialog: ReactNode) => createPortal(dialog, document.body);

/** The box for the name of a tab, with what is wrong with it. */
function NameBox({ name, why, onName }: { name: string; why: string | null; onName: (name: string) => void }) {
  return (
    <label>
      Name
      <input value={name} maxLength={LONGEST_NAME} onChange={(e) => onName(e.target.value)} onFocus={(e) => e.target.select()} aria-invalid={!!why} />
      {why && name.trim() && (
        <span role="alert" className="bad small">
          {why}
        </span>
      )}
    </label>
  );
}

/** `from` is the tab to make a copy of, when that is what was asked for. */
function NewTabDialog({ book, session, onOpen, after, from, onClose }: Props & { after: string; from?: string; onClose: () => void }) {
  const [like, setLike] = useState(from ?? '');
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? (like ? freeName(book, like) : '');
  const why = wrongTabName(book, name);
  const add = () => {
    if (why) return;
    const now = name.replace(/\s+/g, ' ').trim();
    session.plan((b) => (like ? copyTab(b, like, now) : addTab(b, now, after)), `${like ? 'copying' : 'adding'} ${like || now}`);
    onClose();
    onOpen(now);
  };
  return (
    <Dialog title={from ? `Copy ${from}` : 'New tab'} onClose={onClose}>
      <form className="plan-form" onSubmit={(e) => (e.preventDefault(), add())}>
        <NameBox name={name} why={why} onName={setTyped} />
        {!from && (
          <label>
            Start with
            <select value={like} onChange={(e) => setLike(e.target.value)}>
              <option value="">an empty tab</option>
              {book.tabs.map((t) => (
                <option key={t.name} value={t.name}>
                  a copy of {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="small">{like ? `The copy has everything that is in ${like} now. What you change in it doesn’t change ${like}.` : 'Its formulas can look at your other tabs, like all formulas here.'}</p>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!!why}>
            {like ? 'Make the copy' : 'Add it'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function RenameDialog({ book, session, onOpen, tab, onClose }: Props & { tab: Tab; onClose: () => void }) {
  const [name, setName] = useState(tab.name);
  const why = wrongTabName(book, name, tab.name);
  return (
    <Dialog title={`Rename ${tab.name}`} onClose={onClose}>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (why) return;
          const now = name.replace(/\s+/g, ' ').trim();
          session.plan((b) => renameTab(b, tab.name, now), `renaming ${tab.name}`);
          onClose();
          onOpen(now);
        }}
      >
        <NameBox name={name} why={why} onName={setName} />
        <p className="small">Formulas that look at it get the new name too.</p>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!!why || name === tab.name}>
            Rename it
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

/** Only for a tab that something goes by. Any other one is removed at once, and Undo brings it back. */
function RemoveDialog({ tab, missed: { tabs, byApp }, onAway, onRemove, onClose }: { tab: Tab; missed: Missed; onAway: () => void; onRemove: () => void; onClose: () => void }) {
  return (
    <Dialog title={`Remove ${tab.name}?`} onClose={onClose}>
      <div className="plan-form">
        {tabs.length > 0 && (
          <p>
            <strong>{list(tabs.length > 5 ? [...tabs.slice(0, 4), `${tabs.length - 4} more`] : tabs)}</strong> {tabs.length === 1 ? 'has' : 'have'} formulas that look at it. Without it, those can’t be worked out.
          </p>
        )}
        {byApp && <p>The finance app {tabs.length > 0 ? 'reads it too' : 'reads this tab'}, and wouldn’t find it any more.</p>}
        <p>Put it away instead, and it is out of the list while everything goes on working.</p>
        <footer>
          <button onClick={onClose}>Cancel</button>
          <button onClick={() => (onClose(), onRemove())}>Remove it</button>
          <button className="primary" onClick={() => (onClose(), onAway())}>
            Put it away
          </button>
        </footer>
      </div>
    </Dialog>
  );
}

/** The button that adds a tab, behind the names of the others. */
export function NewTab({ book, session, after, onOpen }: Props & { after: string }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button className="more" onClick={() => setOpen(true)} title="Add a tab, empty or as a copy of another one">
        + New tab
      </button>
      {isOpen && overAll(<NewTabDialog book={book} session={session} onOpen={onOpen} after={after} onClose={() => setOpen(false)} />)}
    </>
  );
}

/** The menu of the tab that is open. `more` is what else can be done with it here. */
export function TabMenu({ book, session, tab, onOpen, isAway, more = [] }: Props & { tab: Tab; isAway: boolean; more?: Choice[] }) {
  const [asks, setAsks] = useState<'copy' | 'rename' | 'remove' | null>(null);
  const missed = useMemo(() => (asks === 'remove' ? missing(book, tab.name) : null), [asks, book, tab.name]);
  const { name } = tab;
  const put = (isOut: boolean) => session.plan((b) => putAway(b, name, isOut), `${isOut ? 'putting away' : 'bringing back'} ${name}`, isOut ? `Put ${name} away. Formulas that look at it keep working.` : `${name} is back in the list.`);
  const remove = () => {
    session.plan((b) => removeTab(b, name), `removing ${name}`, `Removed ${name}.`);
    onOpen();
  };
  const onRemove = () => {
    const { tabs, byApp } = missing(book, name);
    if (tabs.length || byApp) setAsks('remove');
    else remove();
  };
  const fixed = isFixed(name) ? 'The finance app looks for its settings in it' : undefined;
  const onClose = () => setAsks(null);
  return (
    <>
      <MenuButton
        id="tab-menu"
        className="tab-menu"
        label={`What to do with ${name}`}
        title="Rename, copy or remove this tab"
        groups={[
          [
            { name: 'Rename…', hint: fixed, go: fixed ? undefined : () => setAsks('rename') },
            { name: 'Copy…', go: () => setAsks('copy') },
            { name: 'Remove', hint: fixed ?? (book.tabs.length > 1 ? undefined : 'It is the only one'), go: fixed || book.tabs.length < 2 ? undefined : onRemove },
          ],
          [...more, { name: isAway ? 'Bring it back into the list' : 'Put it away', hint: isAway ? undefined : 'Out of the list, and formulas can still look at it', go: () => put(!isAway) }],
        ]}
      >
        <span aria-hidden="true">▾</span>
      </MenuButton>
      {asks === 'copy' && overAll(<NewTabDialog book={book} session={session} onOpen={onOpen} after={name} from={name} onClose={onClose} />)}
      {asks === 'rename' && overAll(<RenameDialog book={book} session={session} onOpen={onOpen} tab={tab} onClose={onClose} />)}
      {asks === 'remove' && missed && overAll(<RemoveDialog tab={tab} missed={missed} onAway={() => put(true)} onRemove={remove} onClose={onClose} />)}
    </>
  );
}
