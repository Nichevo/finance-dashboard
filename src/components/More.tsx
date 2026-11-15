import type { Settings } from '../settings';
import { SettingsPanel } from './SettingsPanel';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onForget: () => void;
  onClearOffline: () => void;
  offlineNote: string;
}

export function More({ settings, onChange, onForget, onClearOffline, offlineNote }: Props) {
  return (
    <div className="screen">
      <h1>More</h1>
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
      <section className="card">
        <h2>Coming next</h2>
        <ul className="plain">
          <li>Inside a category: merchants from the bank tables</li>
          <li>Needs, wants and trends over the years</li>
          <li>Future: what-if and job-loss scenarios</li>
          <li>Investments against the market</li>
          <li>Partner, home assets and method notes</li>
        </ul>
      </section>
    </div>
  );
}
