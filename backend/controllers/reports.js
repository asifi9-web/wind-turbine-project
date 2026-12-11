import { Prediction, PreprocessingJob } from '../models/index.js';
import { ml } from '../services/ml.js';
import { toCsv } from '../utils/csv.js';
import { HttpError, log } from '../utils/http.js';
import { detect, summaryData } from './analytics.js';

export async function summary(req, res) {
  const { dataset, preprocessing, models, trainingRuns } = await summaryData(req);
  res.json({ datasetName: dataset.name, preprocessing, models, trainingRuns });
}

const send = (res, type, name, body) => {
  res.set({ 'content-type': type, 'content-disposition': `attachment; filename="${name}"` });
  res.send(body);
};

export async function exportReport(req, res) {
  const { format = 'pdf', type = 'metrics' } = req.query;
  const { dataset, preprocessing, models } = await summaryData(req);
  await log(req, 'report.export', `${format} ${format === 'csv' ? type : ''}`.trim());

  if (format === 'pdf') {
    const pdf = await ml('/reports/pdf', {
      binary: true,
      body: {
        path: dataset.filePath, mapping: dataset.mapping, preprocessing,
        modelIds: models.map((m) => m.modelId), datasetName: dataset.name,
        generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      },
    });
    return send(res, 'application/pdf', 'wind-turbine-report.pdf', pdf);
  }
  if (format !== 'csv') throw new HttpError(400, 'format must be pdf or csv');

  if (type === 'cleaned') {
    const job = await PreprocessingJob.findOne({ user: req.user.id, dataset: dataset._id }).sort({ createdAt: -1 });
    if (!job) throw new HttpError(409, 'Run preprocessing first');
    const data = await ml(`/preprocess/${job.processedId}/download`, { method: 'GET', binary: true });
    return send(res, 'text/csv', 'cleaned-data.csv', data);
  }
  let headers;
  let rows;
  if (type === 'metrics') {
    headers = ['model', 'task', 'features', 'r2', 'rmse_kw', 'mae_kw', 'test_samples'];
    rows = models.map((m) => [m.name, m.task, m.preset ?? 'current', m.metrics.r2, m.metrics.rmse, m.metrics.mae, m.metrics.samples]);
  } else if (type === 'anomalies') {
    const { result } = await detect(req);
    headers = ['time', 'category', 'type', 'wind_speed', 'actual_kw', 'theoretical_kw', 'z_score', 'message'];
    rows = result.events.map((e) => [e.time, e.category, e.type, e.windSpeed, e.actual, e.theoretical, e.zScore, e.message]);
  } else if (type === 'predictions') {
    const items = await Prediction.find({ user: req.user.id, dataset: dataset._id }).sort({ createdAt: -1 });
    headers = ['requested_at', 'model', 'time', 'predicted_kw', 'lower_kw', 'upper_kw', 'actual_kw'];
    rows = items.flatMap((p) => p.points.map((x) =>
      [p.createdAt.toISOString(), p.modelName, x.time, x.predicted, x.lower, x.upper, x.actual]));
  } else {
    throw new HttpError(400, 'Unknown export type');
  }
  return send(res, 'text/csv; charset=utf-8', `${type}.csv`, toCsv(headers, rows));
}
