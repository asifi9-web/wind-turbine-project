import { useState } from 'react';
import { C, Lines } from '../charts';
import { Async, Card, Empty, ErrorBox, Field, NeedDataset, PageHead, Stat, Table, fmt, when } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';

const COLS = { active_power: 'Power (kW)', wind_speed: 'Wind (m/s)', wind_direction: 'Direction (°)', theoretical_power: 'Theoretical (kW)' };
const blank = () => Array.from({ length: 10 }, () => ({ timestamp: '', active_power: '', wind_speed: '', wind_direction: '', theoretical_power: '' }));

export function PredictionResult({ result }) {
  const one = result.points.length === 1 ? result.points[0] : null;
  return (
    <Card title="Result" note={`${result.modelName} · requested ${new Date(result.createdAt).toLocaleString()}`}>
      {result.notes?.map((n) => <div className="alert warn" key={n}>{n}</div>)}
      {one ? (
        <div className="grid kpi">
          <Stat label="Predicted active power" value={fmt(one.predicted, 1)} unit="kW" />
          <Stat label={`${fmt(result.level * 100)}% empirical range`} value={`${fmt(one.lower)} – ${fmt(one.upper)}`} unit="kW" hint="From validation errors at similar output levels" />
          <Stat label="Actual power" value={fmt(one.actual, 1)} unit={one.actual === null ? '' : 'kW'} />
          <Stat label="Forecast for" value={one.time ? when(one.time) : 'Not dated'} />
        </div>
      ) : (
        <>
          {result.metrics && <p>MAE {fmt(result.metrics.mae, 1)} kW · RMSE {fmt(result.metrics.rmse, 1)} kW over {fmt(result.points.length)} records.</p>}
          <Lines height={320} yLabel="kW" x="label" data={result.points.map((p) => ({ ...p, label: when(p.time).slice(5) }))}
            series={[{ key: 'actual', name: 'Actual', color: C[1] }, { key: 'predicted', name: 'Predicted', color: C[2] }]} />
          <Table rows={result.points.slice(0, 50)} columns={[
            { key: 'time', label: 'Time', render: (p) => when(p.time) }, { key: 'predicted', label: 'Predicted', num: true, render: (p) => fmt(p.predicted, 1) },
            { key: 'range', label: 'Range', num: true, render: (p) => `${fmt(p.lower)} – ${fmt(p.upper)}` }, { key: 'actual', label: 'Actual', num: true, render: (p) => fmt(p.actual, 1) },
          ]} />
          {result.points.length > 50 && <p className="muted">First 50 rows shown. Export all from Reports.</p>}
        </>
      )}
    </Card>
  );
}

function Form({ dataset, models }) {
  const [modelId, setModelId] = useState(models[0].modelId);
  const [mode, setMode] = useState('manual');
  const [end, setEnd] = useState((dataset.end || '2018-12-31T12:00').slice(0, 16));
  const [range, setRange] = useState({ start: '2018-12-30T00:00', end: '2018-12-31T00:00' });
  const [rows, setRows] = useState(blank);
  const [fromData, setFromData] = useState(false);
  const [now, setNow] = useState({ windSpeed: '', windDirection: '', theoreticalPower: '', timestamp: '' });
  const [result, setResult] = useState(null);
  const { busy, error, run } = useAction();
  const model = models.find((m) => m.modelId === modelId) || models[0];
  const fields = model.task === 'forecast' ? model.features : [];

  const loadWindow = () => run(async () => {
    const { data } = await api.post('/ml/window', { datasetId: dataset.id, end });
    setRows(data.sequence.map((r) => ({ ...r, timestamp: r.timestamp.slice(0, 16) })));
    setFromData(true);
  });
  const edit = (i, key, value) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
    setFromData(false);
  };
  const number = (v) => (v === '' ? null : Number(v));

  const submit = (e) => {
    e.preventDefault();
    let payload = range;
    if (mode === 'manual' && model.task === 'estimation') {
      payload = { windSpeed: number(now.windSpeed), windDirection: number(now.windDirection), theoreticalPower: number(now.theoreticalPower), timestamp: now.timestamp || null };
    } else if (mode === 'manual') {
      payload = {
        useActual: fromData,
        sequence: rows.map((r) => ({ timestamp: r.timestamp || null, ...Object.fromEntries(fields.map((f) => [f, number(r[f])])) })),
      };
    }
    run(async () => setResult((await api.post('/ml/predict', { modelId: model.modelId, mode, payload })).data));
  };

  return (
    <>
      <Card title="Inputs">
        <ErrorBox message={error} />
        <form onSubmit={submit}>
          <div className="form-row">
            <Field label="Model">
              <select value={model.modelId} onChange={(e) => { setModelId(e.target.value); setResult(null); }}>
                {models.map((m) => <option key={m.modelId} value={m.modelId}>{m.name} · {m.task}{m.preset ? ` (${m.preset})` : ''} · RMSE {fmt(m.metrics.rmse)}</option>)}
              </select>
            </Field>
            <Field label="Predict">
              <select value={mode} onChange={(e) => { setMode(e.target.value); setResult(null); }}>
                <option value="manual">{model.task === 'forecast' ? 'Next 10 minutes from a sequence' : 'From conditions I enter'}</option>
                <option value="range">A date/time range from the dataset</option>
              </select>
            </Field>
          </div>

          {mode === 'range' && (
            <div className="form-row">
              {['start', 'end'].map((k) => (
                <Field key={k} label={k === 'start' ? 'From' : 'To (up to 31 days)'}><input type="datetime-local" required value={range[k]} onChange={(e) => setRange({ ...range, [k]: e.target.value })} /></Field>
              ))}
            </div>
          )}

          {mode === 'manual' && model.task === 'estimation' && (
            <div className="form-row">
              <Field label="Wind speed (m/s)"><input type="number" step="any" min="0" max="60" required value={now.windSpeed} onChange={(e) => setNow({ ...now, windSpeed: e.target.value })} /></Field>
              <Field label="Wind direction (°)"><input type="number" step="any" min="0" max="360" required value={now.windDirection} onChange={(e) => setNow({ ...now, windDirection: e.target.value })} /></Field>
              <Field label="Theoretical power (optional)"><input type="number" step="any" min="0" value={now.theoreticalPower} onChange={(e) => setNow({ ...now, theoreticalPower: e.target.value })} /></Field>
              <Field label="Date/time (optional)"><input type="datetime-local" value={now.timestamp} onChange={(e) => setNow({ ...now, timestamp: e.target.value })} /></Field>
            </div>
          )}

          {mode === 'manual' && model.task === 'forecast' && (
            <>
              <div className="form-row">
                <Field label="Load 10 real records ending at"><input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
                <button type="button" className="btn ghost" onClick={loadWindow} disabled={busy}>Load sequence</button>
              </div>
              <p className="muted">Or type values. Rows run oldest to newest, 10 minutes apart.</p>
              <div className="table-wrap">
                <table className="inputs">
                  <thead><tr><th>Step</th><th>Time</th>{fields.map((f) => <th key={f}>{COLS[f]}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td><input type="datetime-local" aria-label={`Time ${i + 1}`} value={r.timestamp} onChange={(e) => edit(i, 'timestamp', e.target.value)} /></td>
                        {fields.map((f) => <td key={f}><input type="number" step="any" required aria-label={`${COLS[f]} ${i + 1}`} value={r[f] ?? ''} onChange={(e) => edit(i, f, e.target.value)} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <button className="btn" disabled={busy}>{busy ? 'Working…' : 'Generate prediction'}</button>
        </form>
      </Card>
      {result && <PredictionResult result={result} />}
    </>
  );
}

function Content({ dataset }) {
  const models = useApi('/ml/models', { datasetId: dataset.id });
  const detail = useApi(`/datasets/${dataset.id}`);
  return (
    <Async state={models}>
      {(list) => {
        if (!list.length) return <Card><Empty title="No trained models">Train a baseline model or the LSTM first.</Empty></Card>;
        if (!detail.data) return null;
        return <Form dataset={{ ...dataset, end: detail.data.profile.end }} models={[...list].sort((a, b) => a.metrics.rmse - b.metrics.rmse)} />;
      }}
    </Async>
  );
}

export default function Predict() {
  return (
    <>
      <PageHead title="Power generation prediction" text="Every number comes from a saved, trained model." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
