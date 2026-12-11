import { useState } from 'react';
import { Bars, Boxes, C, Heatmap, Lines, Points } from '../charts';
import { Async, Card, Empty, Field, NeedDataset, PageHead, fmt } from '../components/ui';
import { useApi } from '../hooks/useApi';

const FILTERS = [
  ['from', 'From date', 'date'], ['to', 'To date', 'date'], ['wsMin', 'Min wind (m/s)'], ['wsMax', 'Max wind (m/s)'],
  ['wdMin', 'Direction from (°)'], ['wdMax', 'Direction to (°)'], ['powerMin', 'Min power (kW)'], ['powerMax', 'Max power (kW)'],
];
const actualTheory = [{ key: 'actual', name: 'Actual', color: C[1] }, { key: 'theoretical', name: 'Theoretical', color: C[2] }];
const count = [{ key: 'count', name: 'Records', color: C[1] }];

function Content({ dataset }) {
  const [draft, setDraft] = useState({});
  const [filters, setFilters] = useState({});
  const state = useApi('/analytics/eda', { datasetId: dataset.id, ...filters });
  return (
    <>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); setFilters(draft); }}>
          <div className="form-row">
            {FILTERS.map(([key, label, type = 'number']) => (
              <Field key={key} label={label}><input type={type} step="any" value={draft[key] || ''} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></Field>
            ))}
          </div>
          <button className="btn">Apply filters</button>{' '}
          <button type="button" className="btn ghost" onClick={() => { setDraft({}); setFilters({}); }}>Reset</button>
        </form>
      </Card>
      <Async state={state} loadingText="Analysing…">
        {(d) => (d.rows === 0 ? <Card><Empty title="No records match these filters" /></Card> : (
          <>
            <p className="muted">Showing {fmt(d.rows)} of {fmt(d.totalRows)} records.</p>
            <div className="grid two">
              <Card title="Wind speed distribution"><Bars data={d.windSpeedHistogram} x="bin" xLabel="m/s" yLabel="Records" series={count} /></Card>
              <Card title="Actual vs theoretical power curve" note="Median per 0.5 m/s"><Lines data={d.powerCurve} x="windSpeed" xLabel="m/s" yLabel="kW" series={actualTheory} /></Card>
              <Card title="Power generation trend" note="Daily mean" className="wide"><Lines data={d.daily} x="date" yLabel="kW" series={actualTheory} /></Card>
              <Card title="Monthly power generation" note="MWh"><Bars data={d.monthly} x="month" yLabel="MWh" series={[{ key: 'energyMWh', name: 'Actual', color: C[1] }, { key: 'theoreticalMWh', name: 'Theoretical', color: C[2] }]} /></Card>
              <Card title="Hourly power generation" note="Mean by hour of day"><Bars data={d.hourly} x="hour" xLabel="Hour" yLabel="kW" series={actualTheory} /></Card>
              <Card title="Wind direction: how often" note="Records per sector"><Bars data={d.direction} x="sector" yLabel="Records" series={count} /></Card>
              <Card title="Wind direction: power" note="Mean kW per sector"><Bars data={d.direction} x="sector" yLabel="kW" series={actualTheory} /></Card>
              <Card title="Actual vs theoretical by record" note="Sample of records" className="wide">
                <Points x="windSpeed" y="kw" xLabel="Wind speed (m/s)" yLabel="kW" series={[
                  { name: 'Actual', color: C[1], data: d.scatter.map((r) => ({ windSpeed: r.windSpeed, kw: r.actual })) },
                  { name: 'Theoretical', color: C[2], data: d.scatter.map((r) => ({ windSpeed: r.windSpeed, kw: r.theoretical })) },
                ]} />
              </Card>
              <Card title="Correlation heatmap" className="wide"><Heatmap {...d.correlation} /></Card>
              {Object.entries(d.distributions).map(([name, bins]) => (
                <Card key={name} title={`Distribution: ${name}`}><Bars data={bins} x="bin" height={220} yLabel="Records" series={count} /></Card>
              ))}
              <Card title="Outliers" note="Box = middle 50%, line = 1.5×IQR whiskers, red = outlier range" className="wide"><Boxes boxes={d.boxes} /></Card>
              <Card title="Missing values by column" note="Whole file">
                {d.missing.columns.some((c) => c.missing)
                  ? <Bars data={d.missing.columns} x="column" series={[{ key: 'missing', name: 'Missing cells', color: C[1] }]} />
                  : <Empty title="No missing values">Every field is filled in every row.</Empty>}
              </Card>
              <Card title="Missing 10-minute intervals by month" note="Whole file"><Bars data={d.missing.intervalsByMonth} x="month" series={[{ key: 'missing', name: 'Intervals', color: C[1] }]} /></Card>
            </div>
          </>
        ))}
      </Async>
    </>
  );
}

export default function Eda() {
  return (
    <>
      <PageHead title="Exploratory data analysis" text="Filter the records and every chart updates." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
