import { useEffect, useState } from 'react';
import { C, Lines } from '../charts';
import ModelPlots from '../charts/ModelPlots';
import { JobProgress, useJob } from '../components/Jobs';
import { Async, Card, Empty, ErrorBox, Field, NeedDataset, PageHead, Stat, Table, fmt, when } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';

const Curves = ({ history }) => (
  <div className="grid two">
    <Card title="Loss curves" note="Mean squared error, scaled"><Lines data={history} x="epoch" xLabel="Epoch" series={[{ key: 'loss', name: 'Training', color: C[1] }, { key: 'valLoss', name: 'Validation', color: C[2] }]} /></Card>
    <Card title="MAE curves" note="Mean absolute error, scaled"><Lines data={history} x="epoch" xLabel="Epoch" series={[{ key: 'mae', name: 'Training', color: C[1] }, { key: 'valMae', name: 'Validation', color: C[2] }]} /></Card>
  </div>
);

function Result({ id }) {
  const state = useApi(`/ml/models/${id}`);
  return (
    <Async state={state}>
      {(m) => {
        const gain = (m.persistence.rmse - m.metrics.rmse) / m.persistence.rmse;
        return (
          <>
            <div className="grid kpi">
              <Stat label="Trainable parameters" value={fmt(m.trainableParameters)} />
              <Stat label="Test R²" value={fmt(m.metrics.r2, 4)} />
              <Stat label="Test RMSE" value={fmt(m.metrics.rmse, 1)} unit="kW" />
              <Stat label="Test MAE" value={fmt(m.metrics.mae, 1)} unit="kW" />
              <Stat label="Persistence RMSE" value={fmt(m.persistence.rmse, 1)} unit="kW" hint={`LSTM is ${fmt(Math.abs(gain) * 100, 1)}% ${gain > 0 ? 'better' : 'worse'}`} />
              <Stat label="Epochs run" value={m.epochsRun} hint={`Best was epoch ${m.bestEpoch}`} />
            </div>
            <Card title="Architecture" note={`Input (10, ${m.features.length}): ${m.features.join(', ').replaceAll('_', ' ')}. Adam optimizer, MSE loss.`}>
              <Table rows={m.architecture} columns={[
                { key: 'layer', label: 'Layer' }, { key: 'units', label: 'Units', num: true }, { key: 'outputShape', label: 'Output shape' },
                { key: 'params', label: 'Parameters', num: true, render: (a) => fmt(a.params) },
              ]} />
            </Card>
            <Curves history={m.history} />
            <ModelPlots model={m} />
          </>
        );
      }}
    </Async>
  );
}

function Content({ dataset }) {
  const runs = useApi('/lstm/history', { datasetId: dataset.id });
  const [form, setForm] = useState({ preset: 'history', epochs: 30, batchSize: 32, patience: 5 });
  const [selected, setSelected] = useState('');
  const { job, setJob, active } = useJob(runs.reload);
  const { busy, error, run } = useAction();
  useEffect(() => { // resume watching a job started earlier
    const pending = runs.data?.find((r) => ['queued', 'running'].includes(r.status));
    if (pending && !job) setJob(pending);
  }, [runs.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const train = () => run(async () => { setSelected(''); setJob((await api.post('/lstm/train', { datasetId: dataset.id, ...form })).data); });
  const number = (key, label, min, max) => (
    <Field label={label}><input type="number" min={min} max={max} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} /></Field>
  );

  return (
    <>
      <Card title="Train the LSTM" note="LSTM(50) → LSTM(50) → Dense(25, ReLU) → Dense(1), with early stopping on validation loss.">
        <ErrorBox message={error} />
        <div className="form-row">
          <Field label="Features per step">
            <select value={form.preset} onChange={(e) => setForm({ ...form, preset: e.target.value })}>
              <option value="history">Past power, wind speed, direction</option>
              <option value="weather">Wind speed, theoretical power, direction</option>
            </select>
          </Field>
          {number('epochs', 'Epochs', 1, 200)}{number('batchSize', 'Batch size', 8, 1024)}{number('patience', 'Early-stop patience', 1, 50)}
        </div>
        <button className="btn" onClick={train} disabled={busy || active}>Start training</button>
        <JobProgress job={job} />
      </Card>
      {active && job.live?.history && <Curves history={job.live.history} />}
      <Async state={runs}>
        {(list) => {
          const done = list.filter((r) => r.status === 'completed');
          if (!done.length) return active ? null : <Card><Empty title="No trained LSTM yet" /></Card>;
          const current = done.find((r) => r._id === selected) || done[0];
          return (
            <>
              <Card title="Training history">
                <Table rows={done} rowKey="_id" columns={[
                  { key: 'createdAt', label: 'Run', render: (r) => <button className={`link ${r._id === current._id ? 'on' : ''}`} onClick={() => setSelected(r._id)}>{when(r.createdAt)} UTC</button> },
                  { key: 'preset', label: 'Features', render: (r) => r.models[0].preset },
                  { key: 'epochs', label: 'Epochs', num: true, render: (r) => r.models[0].epochsRun },
                  { key: 'rmse', label: 'RMSE (kW)', num: true, render: (r) => fmt(r.models[0].metrics.rmse, 1) },
                  { key: 'r2', label: 'R²', num: true, render: (r) => fmt(r.models[0].metrics.r2, 4) },
                ]} />
              </Card>
              <Result key={current._id} id={current.models[0].modelId} />
            </>
          );
        }}
      </Async>
    </>
  );
}

export default function Lstm() {
  return (
    <>
      <PageHead title="LSTM / RNN training" text="Sequence model on 10 time steps." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
