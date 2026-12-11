import { RefreshCw, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Async, Card, Empty, ErrorBox, Field, PageHead, Pager, Stat, Table, fmt, when } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';

const FIELDS = {
  timestamp: 'Date/Time', active_power: 'Active power (kW)', wind_speed: 'Wind speed (m/s)',
  theoretical_power: 'Theoretical power curve', wind_direction: 'Wind direction (°)',
};

function FileButton({ label, icon: Icon, onFile, busy, ghost }) {
  return (
    <label className={`btn ${ghost ? 'ghost' : ''} ${busy ? 'disabled' : ''}`}>
      <Icon size={16} />{busy ? 'Uploading…' : label}
      <input type="file" accept=".csv" hidden disabled={busy}
        onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );
}

function Mapping({ dataset, onSaved }) {
  const [mapping, setMapping] = useState(dataset.mapping);
  const { busy, error, run } = useAction();
  const save = () => run(async () => { await api.put(`/datasets/${dataset.id}/mapping`, { mapping }); await onSaved(); });
  return (
    <Card title="Column mapping" note="Match each required field to a column in your file. Saving a new mapping clears trained models for this dataset.">
      <ErrorBox message={error || dataset.profile?.problems?.[0]} />
      <div className="form-row">
        {Object.entries(FIELDS).map(([key, label]) => (
          <Field key={key} label={label}>
            <select value={mapping[key] || ''} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value || null })}>
              <option value="">Not mapped</option>
              {dataset.profile.columns.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        ))}
      </div>
      <button className="btn" disabled={busy || Object.values(mapping).some((v) => !v)} onClick={save}>Save mapping</button>
    </Card>
  );
}

function Preview({ id }) {
  const [q, setQ] = useState({ page: 1, size: 15, search: '', sort: '', order: 'asc' });
  const [text, setText] = useState('');
  const state = useApi(`/datasets/${id}/preview`, q);
  return (
    <Card title="Data preview" actions={
      <form className="inline" onSubmit={(e) => { e.preventDefault(); setQ({ ...q, search: text, page: 1 }); }}>
        <input placeholder="Search values" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn ghost">Search</button>
      </form>
    }>
      <Async state={state}>
        {(d) => (
          <>
            <div className="form-row">
              <Field label="Sort by">
                <select value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value, page: 1 })}>
                  <option value="">File order</option>{d.columns.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Order">
                <select value={q.order} onChange={(e) => setQ({ ...q, order: e.target.value, page: 1 })}>
                  <option value="asc">Ascending</option><option value="desc">Descending</option>
                </select>
              </Field>
            </div>
            <Table columns={d.columns.map((c) => ({ key: c, label: c }))} rows={d.rows} empty="No matching rows" />
            <Pager {...d} onPage={(page) => setQ({ ...q, page })} />
          </>
        )}
      </Async>
    </Card>
  );
}

function Detail({ id }) {
  const { refreshDatasets, setDatasetId } = useApp();
  const state = useApi(`/datasets/${id}`);
  const [version, setVersion] = useState(0);
  const { busy, error, run } = useAction();
  const refresh = async () => { await refreshDatasets(); await state.reload(); setVersion((v) => v + 1); };

  const replace = (file) => run(async () => {
    const form = new FormData();
    form.append('file', file);
    await api.put(`/datasets/${id}/file`, form);
    await refresh();
  });
  const remove = () => {
    if (!window.confirm('Delete this dataset with its models and predictions?')) return;
    run(async () => { await api.delete(`/datasets/${id}`); setDatasetId(''); await refreshDatasets(); });
  };

  return (
    <Async state={state}>
      {(d) => {
        const p = d.profile;
        return (
          <>
            <ErrorBox message={error} />
            <Card title={d.name} note={`${fmt(d.sizeBytes / 1024 / 1024, 2)} MB · ${when(p.start)} to ${when(p.end)}`} actions={
              <div className="actions">
                <FileButton ghost label="Replace file" icon={RefreshCw} onFile={replace} busy={busy} />
                <button className="btn danger" onClick={remove} disabled={busy}><Trash2 size={16} />Delete</button>
              </div>
            }>
              <div className="grid kpi">
                <Stat label="Records" value={fmt(p.records)} />
                <Stat label="Features" value={p.features} />
                <Stat label="Missing values" value={fmt(Object.values(p.missing).reduce((a, b) => a + b, 0))} />
                <Stat label="Duplicate rows" value={fmt(p.duplicates)} />
                <Stat label="Negative power readings" value={fmt(p.negativePower)} />
                <Stat label="Missing 10-min intervals" value={fmt(p.missingIntervals)} />
              </div>
            </Card>
            <Mapping key={`map${version}`} dataset={d} onSaved={refresh} />
            <Card title="Statistical summary">
              <Table rows={p.statistics} rowKey="column" columns={[
                { key: 'column', label: 'Column' },
                ...['count', 'mean', 'std', 'min', '25%', '50%', '75%', 'max'].map((k) => ({ key: k, label: k, num: true, render: (r) => fmt(r[k], k === 'count' ? 0 : 2) })),
              ]} />
            </Card>
            <Card title="Columns">
              <Table rows={p.columns.map((c) => ({ c, type: p.dtypes[c], missing: p.missing[c] }))} rowKey="c"
                columns={[{ key: 'c', label: 'Column' }, { key: 'type', label: 'Type' }, { key: 'missing', label: 'Missing', num: true }]} />
            </Card>
            <Preview key={`prev${version}`} id={id} />
          </>
        );
      }}
    </Async>
  );
}

export default function Datasets() {
  const { datasets, datasetId, setDatasetId, refreshDatasets } = useApp();
  const { busy, error, run } = useAction();
  const upload = (file) => run(async () => {
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post('/datasets/upload', form);
    await refreshDatasets();
    setDatasetId(data.id);
  });
  return (
    <>
      <PageHead title="Datasets" text="Upload, inspect and manage SCADA CSV files.">
        <FileButton label="Upload CSV" icon={Upload} onFile={upload} busy={busy} />
      </PageHead>
      <ErrorBox message={error} />
      {datasets.length === 0
        ? <Card><Empty title="No datasets yet">Upload a CSV with date/time, active power, wind speed, theoretical power and wind direction.</Empty></Card>
        : datasetId && <Detail key={datasetId} id={datasetId} />}
    </>
  );
}
