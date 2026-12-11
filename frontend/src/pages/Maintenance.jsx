import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bars, C, Points } from '../charts';
import { Async, Card, NeedDataset, PageHead, Pager, Stat, Table, fmt, when } from '../components/ui';
import { useApi } from '../hooks/useApi';

function Content({ dataset }) {
  const [category, setCategory] = useState('confirmed');
  const [page, setPage] = useState(1);
  const state = useApi('/maintenance/anomalies', { datasetId: dataset.id, category: category === 'indicator' ? 'confirmed' : category, page });
  const pick = (c) => { setCategory(c); setPage(1); };
  return (
    <Async state={state} loadingText="Screening records…">
      {(d) => (
        <>
          <div className="grid kpi">
            <Stat label="Confirmed anomalies" value={fmt(d.counts.confirmed)} hint="Negative output, or none in usable wind" />
            <Stat label="Statistical anomalies" value={fmt(d.counts.statistical)} hint={`More than ${d.settings.zThreshold} robust deviations from typical`} />
            <Stat label="Possible maintenance indicators" value={fmt(d.counts.indicator)} hint={`Below ${fmt(d.settings.ratioThreshold * 100)}% of curve for ${d.settings.minDuration}+ records`} />
          </div>
          <Card title="Operational insights" note="Derived from this data. The file has no fault labels or component sensors, so no mechanical failure can be diagnosed.">
            {d.insights.map((i) => <div key={i.title} className={`alert ${i.level === 'warning' ? 'warn' : 'info'}`}><div><strong>{i.title}</strong><br />{i.detail}</div></div>)}
          </Card>
          <div className="grid two">
            <Card title="Flagged records" note="Sample against wind speed">
              <Points x="windSpeed" y="actual" xLabel="Wind speed (m/s)" yLabel="kW" series={[
                { name: 'Normal', color: C[1], data: d.scatter.filter((s) => !s.flagged) },
                { name: 'Flagged', color: C[2], data: d.scatter.filter((s) => s.flagged) },
              ]} />
            </Card>
            <Card title="Monthly performance ratio" note="Actual ÷ theoretical while generation was expected">
              <Bars data={d.monthly} x="month" series={[{ key: 'performance', name: 'Ratio', color: C[1] }]} />
            </Card>
          </div>
          <Card title="Details" actions={
            <div className="tabs">
              {[['confirmed', 'Confirmed'], ['statistical', 'Statistical'], ['indicator', 'Maintenance indicators']].map(([k, label]) => (
                <button key={k} className={category === k ? 'on' : ''} onClick={() => pick(k)}>{label}</button>
              ))}
            </div>
          }>
            {category === 'indicator' ? (
              <Table rows={d.episodes} empty="No sustained underperformance" columns={[
                { key: 'start', label: 'Start', render: (e) => when(e.start) }, { key: 'end', label: 'End', render: (e) => when(e.end) },
                { key: 'hours', label: 'Hours', num: true }, { key: 'meanWindSpeed', label: 'Mean wind', num: true },
                { key: 'performance', label: 'Of curve', num: true, render: (e) => `${fmt(e.performance * 100)}%` }, { key: 'lostMWh', label: 'Shortfall MWh', num: true },
              ]} />
            ) : (
              <>
                <Table rows={d.events} empty="Nothing flagged" columns={[
                  { key: 'time', label: 'Time', render: (e) => when(e.time) }, { key: 'message', label: 'Finding' },
                  { key: 'windSpeed', label: 'Wind', num: true }, { key: 'actual', label: 'Actual kW', num: true },
                  { key: 'theoretical', label: 'Curve kW', num: true }, { key: 'zScore', label: 'Score', num: true },
                ]} />
                <Pager page={d.page} size={20} total={d.totalEvents} onPage={setPage} />
              </>
            )}
          </Card>
          <p className="muted">Thresholds can be changed in <Link to="/settings">Settings</Link>.</p>
        </>
      )}
    </Async>
  );
}

export default function Maintenance() {
  return (
    <>
      <PageHead title="Predictive maintenance" text="Abnormal generation and deviation from the power curve." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
