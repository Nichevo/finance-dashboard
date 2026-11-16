import type { Settings } from '../settings';
import { SettingsPanel } from './SettingsPanel';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onForget: () => void;
  onClearOffline: () => void;
  offlineNote: string;
  onStatus: () => void;
}

export function More({ settings, onChange, onForget, onClearOffline, offlineNote, onStatus }: Props) {
  return (
    <div className="screen">
      <h1>More</h1>
      <button className="link-card" onClick={onStatus}>
        <strong>Status and checklist</strong>
        <span>What to update in the sheet this month, what's missing, and what's planned.</span>
      </button>
      <SettingsPanel settings={settings} onChange={onChange} onForget={onForget} />
      <section className="card">
        <h2>Offline copy</h2>
        <p className="muted">
          After each read, a copy of the numbers is kept on this device so the app opens without a connection.
          It never leaves the device.
        </p>
        <p className="muted small">{offlineNote}</p>
        <div className="row">
          <button className="ghost danger" onClick={onClearOffline}>Clear offline data</button>
        </div>
      </section>
    </div>
  );
}
