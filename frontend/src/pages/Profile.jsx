import { useState } from 'react';
import { Async, Card, ErrorBox, Field, PageHead, Table } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';

export default function Profile() {
  const { user, setUser } = useApp();
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [saved, setSaved] = useState('');
  const activity = useApi('/activity');
  const profile = useAction();
  const password = useAction();

  return (
    <>
      <PageHead title="User profile" text={`${user.email} · member since ${new Date(user.createdAt).toLocaleDateString()}`} />
      {saved && <div className="alert ok">{saved}</div>}
      <div className="grid two">
        <Card title="Details">
          <ErrorBox message={profile.error} />
          <form onSubmit={(e) => { e.preventDefault(); profile.run(async () => { setUser((await api.put('/auth/profile', { name })).data); setSaved('Name updated.'); }); }}>
            <Field label="Name"><input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <button className="btn" disabled={profile.busy}>Save</button>
          </form>
        </Card>
        <Card title="Change password">
          <ErrorBox message={password.error} />
          <form onSubmit={(e) => { e.preventDefault(); password.run(async () => { await api.put('/auth/password', pw); setPw({ current: '', next: '' }); setSaved('Password changed.'); }); }}>
            <Field label="Current password"><input type="password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></Field>
            <Field label="New password"><input type="password" required minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" /></Field>
            <button className="btn" disabled={password.busy}>Change password</button>
          </form>
        </Card>
      </div>
      <Card title="Recent activity">
        <Async state={activity}>
          {(rows) => <Table rows={rows} rowKey="_id" empty="No activity yet" columns={[
            { key: 'createdAt', label: 'When', render: (r) => new Date(r.createdAt).toLocaleString() }, { key: 'action', label: 'Action' }, { key: 'detail', label: 'Detail' },
          ]} />}
        </Async>
      </Card>
    </>
  );
}
