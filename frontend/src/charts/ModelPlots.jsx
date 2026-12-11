import { Card } from '../components/ui';
import { Bars, C, Lines, Points } from './index';

/** The evaluation plots shared by the baseline and LSTM pages. */
export default function ModelPlots({ model }) {
  const p = model.plots;
  return (
    <div className="grid two">
      <Card title="Actual vs predicted" note="Test period sample. Dashed line is a perfect prediction.">
        <Points x="actual" y="predicted" xLabel="Actual (kW)" yLabel="Predicted (kW)" diagonal
          series={[{ name: model.name, color: C[1], data: p.scatter }]} />
      </Card>
      <Card title="Residuals" note="Actual minus predicted, against predicted power.">
        <Points x="predicted" y="residual" xLabel="Predicted (kW)" yLabel="Residual (kW)" zero
          series={[{ name: 'Residual', color: C[1], data: p.scatter }]} />
      </Card>
      <Card title="Prediction error distribution" note="Central 99% of test errors.">
        <Bars data={p.errorHistogram} x="error" xLabel="Error (kW)" yLabel="Records" series={[{ key: 'count', name: 'Records', color: C[1] }]} />
      </Card>
      <Card title="Last three days of the test period">
        <Lines data={p.series.map((s) => ({ ...s, time: s.time.slice(5).replace('T', ' ') }))} x="time" yLabel="kW"
          series={[{ key: 'actual', name: 'Actual', color: C[1] }, { key: 'predicted', name: 'Predicted', color: C[2] }]} />
      </Card>
    </div>
  );
}
