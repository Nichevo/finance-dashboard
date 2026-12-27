/** Bank rows from Akahu: asking the program that gets them, and when. Nothing happens until you gave it your tokens. */
import type { Computer } from '../files/computer';
import { noAkahu, readAkahu, type Akahu, type AkahuChoices } from '../model/akahu';

export interface AkahuState {
  /** Null until it is known whether it is used on this PC. */
  is: Akahu | null;
  busy: boolean;
  why: string | null;
}

export const akahuUnknown = (): AkahuState => ({ is: null, busy: false, why: null });

/** When it didn't work, it isn't tried again by itself before this. Akahu itself asks the banks once a day. */
const RETRY_AFTER = 60 * 60_000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class AkahuRows {
  private state = akahuUnknown();
  private asked = -Infinity;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly computer: Computer,
    private readonly now: () => Date,
    private readonly show: (state: AkahuState) => void,
  ) {}

  private set(some: Partial<AkahuState>) {
    this.state = { ...this.state, ...some };
    this.show(this.state);
  }

  /** One at a time, because each of them writes the same files. False when it didn't work, and then what there was stays. */
  private ask(command: 'state' | 'keys' | 'choose' | 'get' | 'forget', input?: unknown): Promise<boolean> {
    const done = this.queue.then(async () => {
      this.set({ busy: true });
      try {
        this.set({ is: readAkahu(await this.computer.akahu(command, input === undefined ? undefined : JSON.stringify(input))), busy: false, why: null });
        return true;
      } catch (e) {
        this.set({ busy: false, why: messageOf(e) });
        return false;
      }
    });
    this.queue = done;
    return done;
  }

  async start() {
    if (await this.ask('state')) await this.getIfDue();
  }

  /** Gets the rows, if you want that each day and it wasn't done today. */
  async getIfDue() {
    const { is, busy } = this.state;
    const now = this.now();
    if (busy || !is?.key || !is.choices.daily || !Object.keys(is.choices.accounts).length) return;
    if ((is.at !== null && new Date(is.at).toDateString() === now.toDateString()) || now.getTime() - this.asked < RETRY_AFTER) return;
    await this.get();
  }

  get() {
    this.asked = this.now().getTime();
    return this.ask('get');
  }

  useKeys = (app: string, user: string) => this.ask('keys', { app, user });

  /** Changes what you chose. An account that is new to it gets its rows right away. */
  async choose(some: Partial<AkahuChoices>) {
    const had = (this.state.is ?? noAkahu()).choices;
    const next = { ...had, ...some };
    // What you ticked shows at once.
    if (this.state.is) this.set({ is: { ...this.state.is, choices: next } });
    const isKept = await this.ask('choose', next);
    if (!isKept && this.state.is) return this.set({ is: { ...this.state.is, choices: had } });
    if (Object.keys(next.accounts).some((id) => !had.accounts[id])) await this.get();
  }

  forget = () => this.ask('forget');
}
