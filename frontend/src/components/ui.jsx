import { AlertCircle, Inbox, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';

export const fmt = (v, digits = 0) =>
  v === null || v === undefined || Number.isNaN(v)
    ? '–'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const when = (v) => (v ? String(v).slice(0, 16).replace('T', ' ') : '–');

export function PageHead({ title, text, children }) {
  return (
    <header className="page-head">
      <div><h1>{title}</h1>{text && <p>{text}</p>}</div>
      <div className="actions">{children}</div>
    </header>
  );
}

export function Card({ title, note, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          <div>{title && <h2>{title}</h2>}{note && <p className="muted">{note}</p>}</div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, unit, hint, icon: Icon }) {
  return (
    <div className="card stat">
      <div className="stat-label">{Icon && <Icon size={16} />}{label}</div>
      <div className="stat-value">{value}{unit && <small>{unit}</small>}</div>
      {hint && <div className="muted">{hint}</div>}
    </div>
  );
}

export const Loading = ({ text = 'Loading…' }) => (
  <div className="state" role="status"><Loader2 className="spin" size={22} /><span>{text}</span></div>
);
export const ErrorBox = ({ message }) =>
  message ? <div className="alert error" role="alert"><AlertCircle size={18} />{message}</div> : null;
export const Empty = ({ title, children }) => (
  <div className="state"><Inbox size={26} /><strong>{title}</strong><span>{children}</span></div>
);

/** Render children only when a request has data. */
export function Async({ state, children, loadingText }) {
  if (state.error) return <ErrorBox message={state.error} />;
  if (!state.data) return state.loading ? <Loading text={loadingText} /> : null;
  return <div className={state.loading ? 'stale' : ''}>{children(state.data)}</div>;
}

export function NeedDataset({ children }) {
  const { dataset } = useApp();
  if (!dataset) {
    return <Empty title="No dataset yet"><Link to="/datasets">Upload a SCADA CSV file</Link> to begin.</Empty>;
  }
  if (!dataset.valid) {
    return <Empty title="Column mapping needed"><Link to="/datasets">Match the columns</Link> for this dataset.</Empty>;
  }
  return children(dataset);
}

export function Table({ columns, rows, empty = 'No rows', rowKey }) {
  if (!rows?.length) return <Empty title={empty} />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={rowKey ? row[rowKey] : i}>
              {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, size, total, onPage }) {
  const pages = Math.max(Math.ceil(total / size), 1);
  return (
    <div className="pager">
      <span className="muted">{fmt(total)} rows · page {page} of {fmt(pages)}</span>
      <button className="btn ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="btn ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export const Field = ({ label, children }) => <label className="field"><span>{label}</span>{children}</label>;
