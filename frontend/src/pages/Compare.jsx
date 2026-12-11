import { Bars, C } from '../charts';
import { Async, Card, Empty, NeedDataset, PageHead, Table, fmt } from '../components/ui';
import { useApi } from '../hooks/useApi';

function Ranking({ title, note, rows }) {
  if (!rows.length) return <Card title={title} note={note}><Empty title="No models for this task yet" /></Card>;
  const data = rows.map((m) => ({ name: m.preset === 'weather' ? `${m.name} (weather)` : m.name, rmse: m.metrics.rmse, mae: m.metrics.mae, r2: m.metrics.r2 }));
  return (
    <Card title={title} note={note}>
      <Table rows={rows} rowKey="modelId" columns={[
        { key: 'rank', label: 'Rank', num: true }, { key: 'name', label: 'Model' }, { key: 'preset', label: 'Features', render: (m) => m.preset || 'current' },
        { key: 'r2', label: 'R²', num: true, render: (m) => fmt(m.metrics.r2, 4) },
        { key: 'rmse', label: 'RMSE (kW)', num: true, render: (m) => fmt(m.metrics.rmse, 1) },
        { key: 'mae', label: 'MAE (kW)', num: true, render: (m) => fmt(m.metrics.mae, 1) },
      ]} />
      <div className="grid two">
        <Bars allLabels data={data} x="name" yLabel="kW" series={[{ key: 'rmse', name: 'RMSE', color: C[1] }, { key: 'mae', name: 'MAE', color: C[2] }]} />
        <Bars allLabels data={data} x="name" yLabel="R²" series={[{ key: 'r2', name: 'R²', color: C[1] }]} />
      </div>
    </Card>
  );
}

function Content({ dataset }) {
  const state = useApi('/ml/compare', { datasetId: dataset.id });
  return (
    <Async state={state}>
      {(d) => (
        <>
          <Ranking title="Forecasting the next 10 minutes" rows={d.forecast}
            note={d.persistence ? `Reference: repeating the last value gives RMSE ${fmt(d.persistence.rmse, 1)} kW and MAE ${fmt(d.persistence.mae, 1)} kW. A useful model should beat it.` : 'Ranked by RMSE.'} />
          <Ranking title="Estimating power from current conditions" rows={d.estimation}
            note="A different, easier question than forecasting, so these are ranked separately." />
        </>
      )}
    </Async>
  );
}

export default function Compare() {
  return (
    <>
      <PageHead title="Model comparison" text="Same chronological test period for every model." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
