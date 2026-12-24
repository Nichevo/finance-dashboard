/** The line above a big table that says what the chosen cell is, with a box to change it in. */
import { useState, type ReactNode } from 'react';

interface Props {
  name: string;
  /** Opens what the column itself can be changed in. Missing when it can't be changed. */
  onColumn?: () => void;
  /** Which month, or what else the row is. */
  where: string;
  /** What can be edited here. Null when nothing can. */
  text: string | null;
  /** What to say when that can't be read. */
  help: string;
  onType: (text: string) => boolean;
  onDone: () => void;
  figure?: string;
  says: string;
  /** What comes under that in smaller letters. */
  more?: ReactNode;
  /** Buttons behind it. `send` types something into the cell. */
  children?: (send: (text: string) => void) => ReactNode;
}

export function Bar({ name, onColumn, where, text, help, onType, onDone, figure, says, more, children }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const send = (t: string) => {
    if (!onType(t)) return setBad(true);
    setTyped(null);
    setBad(false);
    onDone();
  };
  return (
    <div className="card cell-bar">
      <span className="where">
        {onColumn ? (
          <button className="link" onClick={onColumn} title="Change this column">
            <strong>{name}</strong> <span aria-hidden="true">✎</span>
          </button>
        ) : (
          <strong>{name}</strong>
        )}
        <small className="muted" title={where}>
          {where}
        </small>
      </span>
      {text !== null && (
        <input
          aria-label="What is in this cell"
          className={bad ? 'bad' : undefined}
          aria-invalid={bad}
          value={typed ?? text}
          onChange={(x) => (setTyped(x.target.value), setBad(false))}
          onFocus={(x) => x.target.select()}
          onBlur={() => typed !== null && !bad && send(typed)}
          onKeyDown={(x) => {
            if (x.key === 'Enter') send(typed ?? text);
            else if (x.key === 'Escape') (setTyped(null), setBad(false), onDone());
          }}
        />
      )}
      <span className="says">
        {bad ? (
          <span className="bad">{help}</span>
        ) : (
          <>
            <span className="cut" title={says}>
              {figure && <strong className="amount">{figure}</strong>} <span className="muted">{says}</span>
            </span>
            <small className="cut muted" title={typeof more === 'string' ? more : undefined}>
              {more}
            </small>
          </>
        )}
      </span>
      {children?.(send)}
    </div>
  );
}

/** What several chosen cells come to. */
export const sumText = (picked: number[], write: (n: number) => string) => {
  const sum = picked.reduce((a, b) => a + b, 0);
  return `Sum ${write(sum)} · Average ${write(sum / picked.length)} · ${picked.length} cells`;
};
