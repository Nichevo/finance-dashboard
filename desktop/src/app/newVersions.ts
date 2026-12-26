/** New versions of the tool: looking for them now and then, and installing one. */
import type { Computer, Versions } from '../files/computer';

export interface VersionState {
  /** Null until the computer said which version this is. */
  known: Versions | null;
  looking: boolean;
  /** How far the download is, from 0 to 1. Null when there is none. */
  coming: number | null;
  /** Everything is being saved, and then the tool closes. */
  closing: boolean;
  why: string | null;
  /** GitHub doesn’t take the key that is kept here any more. */
  badKey: boolean;
}

export const noNewVersions = (): VersionState => ({ known: null, looking: false, coming: null, closing: false, why: null, badKey: false });

/** GitHub is asked again after this long. When it didn't answer, it is tried again sooner. */
const LOOK_AFTER = 6 * 3_600_000;
const RETRY_AFTER = 30 * 60_000;
/** The first screens after an update say that it is another version. */
const JUST_NOW = 5 * 60_000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class NewVersions {
  private state = noNewVersions();
  /** When GitHub was last asked, whatever came of it. */
  private asked = -Infinity;

  constructor(
    private readonly computer: Computer,
    private readonly now: () => Date,
    private readonly show: (state: VersionState) => void,
  ) {}

  private set(some: Partial<VersionState>) {
    this.state = { ...this.state, ...some };
    this.show(this.state);
  }

  /** Finds out which version this is. Returns what there is to say about it when it is a new one. */
  async start(): Promise<string | null> {
    try {
      const known = await this.computer.versions();
      this.set({ known });
      void this.lookIfDue();
      return known.before && this.now().getTime() - known.since < JUST_NOW ? `This is now version ${known.now}. Files and folders says what is new.` : null;
    } catch (e) {
      this.set({ why: messageOf(e) });
      return null;
    }
  }

  /** Looks for new versions, if that is on, there is a key, and the last time was long enough ago. */
  async lookIfDue() {
    const { known, looking, coming } = this.state;
    const now = this.now().getTime();
    if (!known?.auto || !known.key || looking || coming !== null || now - (known.checked ?? 0) < LOOK_AFTER || now - this.asked < RETRY_AFTER) return;
    await this.look();
  }

  async look() {
    this.asked = this.now().getTime();
    if (await this.ask(() => this.computer.lookForVersions())) this.set({ badKey: false });
    else if (this.state.known?.key) this.set({ badKey: !!this.state.why?.startsWith('The key') });
  }

  /** Whether GitHub took the key. */
  async useKey(key: string): Promise<boolean> {
    const isTaken = await this.ask(() => this.computer.setVersionKey(key));
    if (isTaken) this.set({ badKey: false });
    return isTaken;
  }

  setAuto(on: boolean) {
    return this.ask(() => this.computer.setAutoVersions(on));
  }

  private async ask(what: () => Promise<Versions>): Promise<boolean> {
    this.set({ looking: true });
    try {
      this.set({ known: await what(), looking: false, why: null });
      return true;
    } catch (e) {
      this.set({ looking: false, why: messageOf(e) });
      return false;
    }
  }

  /** Fetches the newest version, has everything saved by `finish`, and starts the installer, which closes the tool. */
  async install(finish: () => Promise<void>) {
    if (this.state.coming !== null) return;
    this.set({ coming: 0, why: null });
    try {
      await this.computer.fetchVersion((coming) => this.state.coming !== null && this.set({ coming }));
      this.set({ closing: true });
      await finish();
      await this.computer.installVersion();
    } catch (e) {
      this.set({ coming: null, closing: false, why: messageOf(e) });
    }
  }
}
