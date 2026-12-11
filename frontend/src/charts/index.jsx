import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
import { Empty, fmt } from '../components/ui';

export const C = { 1: 'var(--series-1)', 2: 'var(--series-2)', 3: 'var(--series-3)' };
const axis = { tick: { fill: 'var(--muted)', fontSize: 11 }, stroke: 'var(--line)', tickLine: false };
const tip = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--muted)' }, itemStyle: { color: 'var(--text)' },
  formatter: (v) => fmt(v, Math.abs(v) < 10 ? 3 : 1), isAnimationActive: false,
};
const label = (value, side) => value && {
  value, fill: 'var(--muted)', fontSize: 11,
  ...(side === 'x' ? { position: 'insideBottom', offset: -2 } : { angle: -90, position: 'insideLeft', style: { textAnchor: 'middle' } }),
};

const Frame = ({ data, height, children }) =>
  data?.length ? <ResponsiveContainer width="100%" height={height}>{children}</ResponsiveContainer> : <Empty title="No data to plot" />;

/** series: [{ key, name, color }] */
export function Lines({ data, x, series, height = 280, xLabel, yLabel, yDomain }) {
  return (
    <Frame data={data} height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: xLabel ? 14 : 0, left: 4 }}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey={x} {...axis} minTickGap={40} label={label(xLabel, 'x')} />
        <YAxis {...axis} width={58} domain={yDomain} label={label(yLabel)} />
        <Tooltip {...tip} />
        {series.length > 1 && <Legend verticalAlign="top" height={26} />}
        {series.map((s) => (
          <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </Frame>
  );
}

export function Bars({ data, x, series, height = 280, xLabel, yLabel, allLabels }) {
  return (
    <Frame data={data} height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: xLabel ? 14 : 0, left: 4 }} barGap={2}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey={x} {...axis} minTickGap={8} label={label(xLabel, 'x')}
          {...(allLabels && { interval: 0, angle: -25, textAnchor: 'end', height: 80 })} />
        <YAxis {...axis} width={58} label={label(yLabel)} />
        <Tooltip {...tip} cursor={{ fill: 'var(--grid)' }} />
        {series.length > 1 && <Legend verticalAlign="top" height={26} />}
        {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    </Frame>
  );
}

/** series: [{ name, color, data }] ; diagonal draws the y = x line. */
export function Points({ series, x, y, height = 300, xLabel, yLabel, diagonal, zero }) {
  const all = series.flatMap((s) => s.data);
  const max = diagonal ? Math.ceil(Math.max(...all.map((d) => Math.max(d[x], d[y])), 1) / 500) * 500 : null;
  return (
    <Frame data={all} height={height}>
      <ScatterChart margin={{ top: 8, right: 12, bottom: xLabel ? 14 : 0, left: 4 }}>
        <CartesianGrid stroke="var(--grid)" />
        <XAxis type="number" dataKey={x} name={xLabel || x} {...axis} label={label(xLabel, 'x')} domain={diagonal ? [0, max] : undefined} />
        <YAxis type="number" dataKey={y} name={yLabel || y} {...axis} width={58} label={label(yLabel)} domain={diagonal ? [0, max] : undefined} />
        <ZAxis range={[14, 14]} />
        <Tooltip {...tip} cursor={{ stroke: 'var(--line)' }} />
        {series.length > 1 && <Legend verticalAlign="top" height={26} />}
        {diagonal && <ReferenceLine segment={[{ x: 0, y: 0 }, { x: max, y: max }]} stroke="var(--muted)" strokeDasharray="4 4" />}
        {zero && <ReferenceLine y={0} stroke="var(--muted)" />}
        {series.map((s) => <Scatter key={s.name} name={s.name} data={s.data} fill={s.color} fillOpacity={0.55} isAnimationActive={false} />)}
      </ScatterChart>
    </Frame>
  );
}

/** Correlation matrix: blue positive, red negative, neutral at zero. Values are printed in every cell. */
export function Heatmap({ labels, matrix }) {
  if (!labels?.length) return <Empty title="No data to plot" />;
  return (
    <div className="table-wrap">
      <table className="heatmap">
        <thead><tr><th />{labels.map((l) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={labels[i]}>
              <th>{labels[i]}</th>
              {row.map((v, j) => (
                <td key={labels[j]} title={`${labels[i]} × ${labels[j]}: ${v ?? 'n/a'}`} style={{
                  background: v === null ? 'transparent'
                    : `color-mix(in srgb, var(${v >= 0 ? '--series-1' : '--negative'}) ${Math.round(Math.abs(v) * 70)}%, var(--surface))`,
                }}>{v === null ? '–' : v.toFixed(2)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Box plot drawn per feature, each on its own scale. */
export function Boxes({ boxes }) {
  return (
    <div className="boxes">
      {boxes.map((b) => {
        const pos = (v) => `${((v - b.min) / (b.max - b.min || 1)) * 100}%`;
        const lo = Math.max(b.lowerFence, b.min);
        const hi = Math.min(b.upperFence, b.max);
        return (
          <div key={b.feature} className="box-row">
            <div><strong>{b.feature}</strong><span className="muted">{fmt(b.outliers)} outliers</span></div>
            <div className="box-track" title={`min ${b.min}, Q1 ${b.q1}, median ${b.median}, Q3 ${b.q3}, max ${b.max}`}>
              <i className="whisker" style={{ left: pos(lo), width: `calc(${pos(hi)} - ${pos(lo)})` }} />
              <i className="box" style={{ left: pos(b.q1), width: `calc(${pos(b.q3)} - ${pos(b.q1)})` }} />
              <i className="median" style={{ left: pos(b.median) }} />
              {b.max > hi && <i className="out" style={{ left: pos(hi), width: `calc(100% - ${pos(hi)})` }} />}
            </div>
            <div className="muted box-scale"><span>{fmt(b.min, 1)}</span><span>median {fmt(b.median, 1)}</span><span>{fmt(b.max, 1)}</span></div>
          </div>
        );
      })}
    </div>
  );
}
