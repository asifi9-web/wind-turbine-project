import { Wind } from 'lucide-react';
import { useState } from 'react';
import { ErrorBox, Field } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction } from '../hooks/useApi';

export default function Auth() {
  const { authenticate } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const { busy, error, run } = useAction();
  const register = mode === 'register';
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    run(() => authenticate(`/auth/${mode}`, register ? form : { email: form.email, password: form.password }));
  };

  return (
    <div className="auth">
      <div className="auth-intro">
        <Wind size={40} />
        <h1>Wind Turbine Data Analysis &amp; Time Series Forecasting</h1>
        <p>Explore SCADA records, compare models, forecast power output and watch for underperformance.</p>
      </div>
      <form className="card" onSubmit={submit}>
        <h2>{register ? 'Create your account' : 'Sign in'}</h2>
        <ErrorBox message={error} />
        {register && <Field label="Name"><input required minLength={2} value={form.name} onChange={set('name')} autoComplete="name" /></Field>}
        <Field label="Email"><input required type="email" value={form.email} onChange={set('email')} autoComplete="email" /></Field>
        <Field label="Password">
          <input required type="password" minLength={register ? 8 : 1} value={form.password} onChange={set('password')}
            autoComplete={register ? 'new-password' : 'current-password'} />
        </Field>
        <button className="btn" disabled={busy}>{busy ? 'Please wait…' : register ? 'Register' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => setMode(register ? 'login' : 'register')}>
          {register ? 'I already have an account' : 'Create an account'}
        </button>
      </form>
    </div>
  );
}
