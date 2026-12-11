import { useState } from 'react';
import { Async, Card, Empty, ErrorBox, Field, NeedDataset, PageHead, Stat, Table, fmt, when } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { api, download } from '../services/api';

function Content({ dataset }) {
  const state = useApi('/preprocessing', { datasetId: dataset.id });
  const [o, setO] = useState({ negativeStrategy: 'train_mean', missingStrategy: 'drop', testFraction: 0.2, validationFraction: 0.1 });
  const { busy, error, run } = useAction();
  const start = () => run(async () => { await api.post('/preprocessing', { datasetId: dataset.id, options: o }); await state.reload(); });

  return (
    <>
      <Card title="Settings" note="The original file is never changed. A cleaned copy is created.">
        <ErrorBox message={error} />
        <div className="form-row">
          <Field label="Negative power">
            <select value={o.negativeStrategy} onChange={(e) => setO({ ...o, negativeStrategy: e.target.value })}>
              <option value="train_mean">Replace with training mean</option><option value="zero">Replace with zero</option><option value="keep">Keep as recorded</option>
            </select>
          </Field>
          <Field label="Missing values">
            <select value={o.missingStrategy} onChange={(e) => setO({ ...o, missingStrategy: e.target.value })}>
              <option value="drop">Drop the row</option><option value="forward_fill">Fill from earlier values</option>
            </select>
          </Field>
          <Field label="Test share"><input type="number" min="0.05" max="0.5" step="0.05" value={o.testFraction} onChange={(e) => setO({ ...o, testFraction: Number(e.target.value) })} /></Field>
          <Field label="Validation share of training"><input type="number" min="0.05" max="0.5" step="0.05" value={o.validationFraction} onChange={(e) => setO({ ...o, validationFraction: Number(e.target.value) })} /></Field>
        </div>
        <button className="btn" onClick={start} disabled={busy}>{busy ? 'Processing…' : 'Run preprocessing'}</button>
        <p className="muted">Date/time conversion, duplicate removal, outlier flagging, Month/Week/Day/Hour features and MinMax scaling are always applied. Splits are chronological, and scalers learn from training rows only.</p>
      </Card>
      <Async state={state}>
        {(jobs) => {
          if (!jobs.length) return <Card><Empty title="Not preprocessed yet">Run preprocessing before training models.</Empty></Card>;
          const r = jobs[0].report;
          return (
            <>
              <div className="grid kpi">
                <Stat label="Rows in" value={fmt(r.inputRows)} />
                <Stat label="Rows out" value={fmt(r.outputRows)} />
                <Stat label="Duplicates removed" value={fmt(r.duplicatesRemoved)} />
                <Stat label="Negative readings" value={fmt(r.negativeValues)} hint={r.replacementValue === null ? 'Kept' : `Replaced with ${fmt(r.replacementValue, 2)} kW`} />
              </div>
              <Card title="Chronological split" actions={<button className="btn ghost" onClick={() => run(() => download('/reports/export', { datasetId: dataset.id, format: 'csv', type: 'cleaned' }, 'cleaned-data.csv'))}>Download cleaned CSV</button>}>
                <Table rows={Object.entries(r.splits).map(([name, s]) => ({ name, ...s }))} rowKey="name" columns={[
                  { key: 'name', label: 'Split' }, { key: 'rows', label: 'Rows', num: true, render: (x) => fmt(x.rows) },
                  { key: 'start', label: 'From', render: (x) => when(x.start) }, { key: 'end', label: 'To', render: (x) => when(x.end) },
                ]} />
              </Card>
              <div className="grid two">
                <Card title="Outliers (IQR rule)" note="Flagged, not removed.">
                  <Table rows={Object.entries(r.outliers).map(([name, v]) => ({ name, ...v }))} rowKey="name" columns={[
                    { key: 'name', label: 'Feature' }, { key: 'count', label: 'Count', num: true }, { key: 'lower', label: 'Lower fence', num: true }, { key: 'upper', label: 'Upper fence', num: true },
                  ]} />
                </Card>
                <Card title="MinMaxScaler ranges" note="Learned from training rows.">
                  <Table rows={Object.entries(r.scaling).map(([name, v]) => ({ name, ...v }))} rowKey="name" columns={[
                    { key: 'name', label: 'Feature' }, { key: 'min', label: 'Min', num: true, render: (x) => fmt(x.min, 2) }, { key: 'max', label: 'Max', num: true, render: (x) => fmt(x.max, 2) },
                  ]} />
                </Card>
              </div>
            </>
          );
        }}
      </Async>
    </>
  );
}

export default function Preprocessing() {
  return (
    <>
      <PageHead title="Data preprocessing" text="Clean, engineer features and split without leakage." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
