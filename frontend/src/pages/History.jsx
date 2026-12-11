import { useState } from 'react';
import { Async, Card, ErrorBox, NeedDataset, PageHead, Table, fmt, when } from '../components/ui';
import { useAction, useApi } from '../hooks/useApi';
import { api } from '../services/api';
import { PredictionResult } from './Predict';

function Content({ dataset }) {
  const state = useApi('/ml/predictions', { datasetId: dataset.id });
  const [open, setOpen] = useState(null);
  const { error, run } = useAction();
  const remove = (id) => run(async () => { await api.delete(`/ml/predictions/${id}`); setOpen(null); await state.reload(); });
  return (
    <>
      <ErrorBox message={error} />
      <Async state={state}>
        {(list) => (
          <Card note="Latest 100">
            <Table rows={list} rowKey="_id" empty="No predictions yet" columns={[
              { key: 'createdAt', label: 'Requested', render: (p) => new Date(p.createdAt).toLocaleString() },
              { key: 'modelName', label: 'Model' }, { key: 'mode', label: 'Type' },
              { key: 'first', label: 'Forecast time', render: (p) => when(p.points[0].time) },
              { key: 'value', label: 'Predicted kW', num: true, render: (p) => (p.points.length === 1 ? fmt(p.points[0].predicted, 1) : `${p.points.length} points`) },
              { key: 'actions', label: '', render: (p) => <><button className="link" onClick={() => setOpen(p)}>View</button> <button className="link danger-text" onClick={() => remove(p._id)}>Delete</button></> },
            ]} />
          </Card>
        )}
      </Async>
      {open && <PredictionResult result={open} />}
    </>
  );
}

export default function History() {
  return (
    <>
      <PageHead title="Prediction history" />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
