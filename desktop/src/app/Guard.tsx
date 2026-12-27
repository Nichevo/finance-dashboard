import { Component, type ReactNode } from 'react';
import { messageOf, type Session } from './session';

interface Props {
  session: Session;
  /** What can't be shown, such as "This screen". */
  what: string;
  children: ReactNode;
}

/** Without this, one mistake in drawing a screen would leave an empty window. */
export class Guard extends Component<Props, { why: string | null }> {
  state = { why: null };

  static getDerivedStateFromError(e: unknown) {
    return { why: messageOf(e) };
  }

  private readonly again = () => this.setState({ why: null });

  render() {
    const { session, what, children } = this.props;
    if (this.state.why === null) return children;
    const { past } = session.get();
    const last = past[past.length - 1];
    return (
      <div className="screen broken">
        <h1>{what} can’t be shown</h1>
        <div className="notice warn" role="alert">
          <span>
            <strong>Something went wrong in the tool.</strong> It is only in how this is shown: your master file isn’t changed by it.
            <small>What it says: {this.state.why}</small>
          </span>
        </div>
        {last && <p>If it started with your last change ({last.label}), undo that.</p>}
        <div className="actions">
          <button className="primary" onClick={this.again}>
            Try again
          </button>
          {last && <button onClick={() => void session.undo().then(this.again)}>Undo the last change</button>}
        </div>
      </div>
    );
  }
}
