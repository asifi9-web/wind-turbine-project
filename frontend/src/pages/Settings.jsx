import { useState } from 'react';
import { Card, ErrorBox, Field, PageHead } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction } from '../hooks/useApi';
import { api } from '../services/api';

export default function Settings() {
  const { user, setUser, theme, setTheme } = useApp();
  const [s, setS] = useState({ zThreshold: user.settings.zThreshold, ratioThreshold: user.settings.ratioThreshold, minDuration: user.settings.minDuration });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const number = (key, label, min, max, step) => (
    <Field label={label}><input type="number" required min={min} max={max} step={step} value={s[key]} onChange={(e) => { setSaved(false); setS({ ...s, [key]: Number(e.target.value) }); }} /></Field>
  );
  return (
    <>
      <PageHead title="Settings" />
      <Card title="Appearance">
        <div className="tabs">
          {['light', 'dark'].map((t) => <button key={t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>{t === 'light' ? 'Light' : 'Dark'}</button>)}
        </div>
      </Card>
      <Card title="Anomaly detection thresholds">
        <ErrorBox message={error} />
        {saved && <div className="alert ok">Saved.</div>}
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { setUser((await api.put('/auth/profile', { settings: s })).data); setSaved(true); }); }}>
          <div className="form-row">
            {number('zThreshold', 'Statistical deviation (robust z)', 1, 20, 0.1)}
            {number('ratioThreshold', 'Underperformance ratio', 0.05, 0.99, 0.01)}
            {number('minDuration', 'Minimum length (10-min records)', 2, 1000, 1)}
          </div>
          <button className="btn" disabled={busy}>Save thresholds</button>
        </form>
      </Card>
    </>
  );
}
