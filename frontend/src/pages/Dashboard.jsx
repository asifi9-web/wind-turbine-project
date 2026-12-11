import { Activity, BrainCircuit, Database, Gauge, Target, Trophy, Wind, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bars, C, Lines, Points } from '../charts';
import { Async, Card, Empty, NeedDataset, PageHead, Stat, fmt } from '../components/ui';
import { useApi } from '../hooks/useApi';

function Content({ dataset }) {
  const state = useApi('/analytics/overview', { datasetId: dataset.id });
  return (
    <Async state={state} loadingText="Reading SCADA records…">
      {(d) => {
        const forecasts = d.models.filter((m) => m.task === 'forecast');
        const preset = forecasts.some((m) => m.preset === 'history') ? 'history' : 'weather';
        const comparison = forecasts.filter((m) => m.preset === preset).map((m) => ({ name: m.name, rmse: m.metrics.rmse, mae: m.metrics.mae }));
        return (
          <>
            <div className="grid kpi">
              <Stat icon={Database} label="Total SCADA records" value={fmt(d.records)} />
              <Stat icon={Wind} label="Average wind speed" value={fmt(d.summary.avgWindSpeed, 2)} unit="m/s" />
              <Stat icon={Zap} label="Average active power" value={fmt(d.summary.avgPower)} unit="kW" />
              <Stat icon={Gauge} label="Maximum active power" value={fmt(d.summary.maxPower)} unit="kW" />
              <Stat icon={Target} label="Average prediction error" value={fmt(d.averageError, 1)} unit={d.averageError ? 'kW' : ''}
                hint={d.models.length ? `Mean test MAE of ${d.models.length} models` : 'Train a model first'} />
              <Stat icon={Trophy} label="Best performing ML model" value={d.bestModel?.name ?? '–'}
                hint={d.bestModel ? `RMSE ${fmt(d.bestModel.metrics.rmse, 1)} kW (${d.bestModel.task})` : 'Train baselines first'} />
              <Stat icon={BrainCircuit} label="LSTM performance" value={d.lstm ? fmt(d.lstm.metrics.r2, 4) : '–'} unit={d.lstm ? 'R²' : ''}
                hint={d.lstm ? `RMSE ${fmt(d.lstm.metrics.rmse, 1)} kW` : 'Not trained yet'} />
              <Stat icon={Activity} label="Energy produced" value={fmt(d.summary.energyMWh)} unit="MWh"
                hint={`${fmt((d.summary.energyMWh / d.summary.theoreticalMWh) * 100, 1)}% of theoretical`} />
            </div>
            <div className="grid two">
              <Card title="Power generation over time" note="Daily mean" className="wide">
                <Lines data={d.daily} x="date" yLabel="kW" series={[{ key: 'actual', name: 'Active power', color: C[1] }]} />
              </Card>
              <Card title="Actual vs theoretical power" note="Median by wind speed">
                <Lines data={d.powerCurve} x="windSpeed" xLabel="Wind speed (m/s)" yLabel="kW"
                  series={[{ key: 'actual', name: 'Actual', color: C[1] }, { key: 'theoretical', name: 'Theoretical', color: C[2] }]} />
              </Card>
              <Card title="Wind speed vs active power" note="Evenly spaced sample of records">
                <Points x="windSpeed" y="actual" xLabel="Wind speed (m/s)" yLabel="kW" series={[{ name: 'Records', color: C[1], data: d.scatter }]} />
              </Card>
              <Card title="Monthly generation" note="Energy in MWh">
                <Bars data={d.monthly} x="month" yLabel="MWh" series={[{ key: 'energyMWh', name: 'Actual', color: C[1] }, { key: 'theoreticalMWh', name: 'Theoretical', color: C[2] }]} />
              </Card>
              <Card title="Forecast model comparison" note={`Test error, lower is better. Window features: ${preset}.`}>
                {comparison.length
                  ? <Bars allLabels data={comparison} x="name" yLabel="kW" series={[{ key: 'rmse', name: 'RMSE', color: C[1] }, { key: 'mae', name: 'MAE', color: C[2] }]} />
                  : <Empty title="No models yet"><Link to="/models">Train baseline models</Link></Empty>}
              </Card>
              <Card title="LSTM training and validation loss" note="Mean squared error on scaled power" className="wide">
                {d.lstmHistory.length
                  ? <Lines data={d.lstmHistory} x="epoch" xLabel="Epoch" series={[{ key: 'loss', name: 'Training', color: C[1] }, { key: 'valLoss', name: 'Validation', color: C[2] }]} />
                  : <Empty title="LSTM not trained"><Link to="/lstm">Train the LSTM</Link></Empty>}
              </Card>
            </div>
          </>
        );
      }}
    </Async>
  );
}

export default function Dashboard() {
  return (
    <>
      <PageHead title="Dashboard" text="Turbine performance at a glance." />
      <NeedDataset>{(d) => <Content dataset={d} />}</NeedDataset>
    </>
  );
}
