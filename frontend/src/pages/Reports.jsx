import { FileDown, FileText } from 'lucide-react';
import { Async, Card, ErrorBox, NeedDataset, PageHead, Stat, fmt } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { download } from '../services/api';

const CSV = { metrics: 'Model metrics', predictions: 'Prediction history', anomalies: 'Anomaly list', cleaned: 'Cleaned dataset' };

function Content({ dataset }) {
  const state = useApi('/reports/summary', { datasetId: dataset.id });
  const { busy, error, run } = useAction();
  const get = (format, type) => run(() => download('/reports/export', { datasetId: dataset.id, format, type }, format === 'pdf' ? 'wind-turbine-report.pdf' : `${type}.csv`));
  return (
    <>
      <ErrorBox message={error} />
      <Async state={state}>
        {(d) => (
          <div className="grid kpi">
            <Stat label="Preprocessing" value={d.preprocessing ? 'Done' : 'Not run'} />
            <Stat label="Models included" value={fmt(d.models.length)} />
            <Stat label="Training runs" value={fmt(d.trainingRuns)} />
          </div>
        )}
      </Async>
      <Card title="Full PDF report" note="Dataset overview, preprocessing, EDA charts, model configurations and metrics, LSTM architecture and history, actual vs predicted, anomalies and conclusions.">
        <button className="btn" disabled={busy} onClick={() => get('pdf')}><FileText size={16} />{busy ? 'Preparing…' : 'Download PDF'}</button>
      </Card>
      <Card title="CSV exports">
        <div className="actions">{Object.entries(CSV).map(([k, label]) => <button key={k} className="btn ghost" disabled={busy} onClick={() => get('csv', k)}><FileDown size={16} />{label}</button>)}</div>
      </Card>
    </>
  );
}

export default function Reports() {
  return (
    <>
      <PageHead title="Reports and downloads" />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
