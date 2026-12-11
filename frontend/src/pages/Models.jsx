import { useState } from 'react';
import { Bars, C } from '../charts';
import ModelPlots from '../charts/ModelPlots';
import { JobProgress, useJob } from '../components/Jobs';
import { Async, Card, Empty, ErrorBox, Field, NeedDataset, PageHead, Table, fmt } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';

const ALGORITHMS = {
  linear_regression: 'Linear Regression', decision_tree: 'Decision Tree', random_forest: 'Random Forest', gradient_boosting: 'Gradient Boosting',
};

function ModelDetail({ id }) {
  const state = useApi(`/ml/models/${id}`);
  return (
    <Async state={state}>
      {(m) => (
        <>
          <ModelPlots model={m} />
          <div className="grid two">
            <Card title="Configuration">
              <Table rows={Object.entries({ ...m.params, 'training samples': m.trainSamples, '90% interval test coverage': `${fmt(m.intervalCoverage * 100, 1)}%` }).map(([k, v]) => ({ k, v: String(v) }))}
                rowKey="k" columns={[{ key: 'k', label: 'Setting' }, { key: 'v', label: 'Value' }]} />
            </Card>
            {m.featureImportance && (
              <Card title="Feature importance"><Bars data={m.featureImportance} x="feature" series={[{ key: 'importance', name: 'Importance', color: C[1] }]} /></Card>
            )}
          </div>
        </>
      )}
    </Async>
  );
}

function Content({ dataset }) {
  const models = useApi('/ml/models', { datasetId: dataset.id });
  const [form, setForm] = useState({ task: 'forecast', preset: 'history', algorithms: Object.keys(ALGORITHMS) });
  const [selected, setSelected] = useState('');
  const { job, setJob, active } = useJob(models.reload);
  const { busy, error, run } = useAction();
  const toggle = (key) => setForm({ ...form, algorithms: form.algorithms.includes(key) ? form.algorithms.filter((a) => a !== key) : [...form.algorithms, key] });
  const train = () => run(async () => setJob((await api.post('/ml/train', { datasetId: dataset.id, ...form })).data));

  return (
    <>
      <Card title="Train baseline models">
        <ErrorBox message={error} />
        <div className="form-row">
          <Field label="Task">
            <select value={form.task} onChange={(e) => setForm({ ...form, task: e.target.value })}>
              <option value="forecast">Forecast next 10 minutes (same inputs as LSTM)</option>
              <option value="estimation">Estimate power from current conditions</option>
            </select>
          </Field>
          {form.task === 'forecast' && (
            <Field label="Window features">
              <select value={form.preset} onChange={(e) => setForm({ ...form, preset: e.target.value })}>
                <option value="history">Past power, wind speed, direction</option>
                <option value="weather">Wind speed, theoretical power, direction</option>
              </select>
            </Field>
          )}
        </div>
        <div className="checks">
          {Object.entries(ALGORITHMS).map(([k, label]) => (
            <label key={k}><input type="checkbox" checked={form.algorithms.includes(k)} onChange={() => toggle(k)} />{label}</label>
          ))}
        </div>
        <button className="btn" onClick={train} disabled={busy || active || !form.algorithms.length}>Train selected models</button>
        <JobProgress job={job} />
      </Card>
      <Async state={models}>
        {(list) => {
          const rows = list.filter((m) => m.kind === 'baseline').sort((a, b) => a.task.localeCompare(b.task) || a.metrics.rmse - b.metrics.rmse);
          if (!rows.length) return <Card><Empty title="No trained models">Run preprocessing, then train.</Empty></Card>;
          const current = rows.find((m) => m.modelId === selected) || rows[0];
          return (
            <>
              <Card title="Test results" note="Select a model to see its plots.">
                <Table rows={rows} rowKey="modelId" columns={[
                  { key: 'name', label: 'Model', render: (m) => <button className={`link ${m.modelId === current.modelId ? 'on' : ''}`} onClick={() => setSelected(m.modelId)}>{m.name}</button> },
                  { key: 'task', label: 'Task', render: (m) => (m.preset ? `${m.task} (${m.preset})` : m.task) },
                  { key: 'r2', label: 'R²', num: true, render: (m) => fmt(m.metrics.r2, 4) },
                  { key: 'rmse', label: 'RMSE (kW)', num: true, render: (m) => fmt(m.metrics.rmse, 1) },
                  { key: 'mae', label: 'MAE (kW)', num: true, render: (m) => fmt(m.metrics.mae, 1) },
                ]} />
              </Card>
              <ModelDetail key={current.modelId} id={current.modelId} />
            </>
          );
        }}
      </Async>
    </>
  );
}

export default function Models() {
  return (
    <>
      <PageHead title="Machine learning models" text="Scikit-learn baselines, saved with Joblib." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
