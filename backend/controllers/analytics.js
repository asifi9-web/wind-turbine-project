import { AnomalyReport, Dataset, ModelTrainingHistory, PreprocessingJob } from '../models/index.js';
import { ml } from '../services/ml.js';
import { trainedModels } from '../services/training.js';
import { HttpError, owned } from '../utils/http.js';

const FILTERS = ['from', 'to', 'wsMin', 'wsMax', 'wdMin', 'wdMax', 'powerMin', 'powerMax'];

async function datasetOf(req) {
  const dataset = await owned(Dataset, req.query.datasetId, req);
  if (!dataset.valid) throw new HttpError(409, 'Fix the column mapping first');
  return dataset;
}

function filtersOf(query) {
  const filters = {};
  for (const key of FILTERS) {
    const value = query[key];
    if (value === undefined || value === '') continue;
    const ok = key === 'from' || key === 'to' ? /^\d{4}-\d{2}-\d{2}$/.test(value) : Number.isFinite(Number(value));
    if (!ok) throw new HttpError(400, `Invalid filter: ${key}`);
    filters[key] = value;
  }
  return filters;
}

const edaFor = (dataset, filters = {}) =>
  ml('/analytics/eda', { body: { path: dataset.filePath, mapping: dataset.mapping, filters } });

export async function eda(req, res) {
  res.json(await edaFor(await datasetOf(req), filtersOf(req.query)));
}

export async function correlation(req, res) {
  const data = await edaFor(await datasetOf(req), filtersOf(req.query));
  res.json(data.correlation ?? { labels: [], matrix: [] });
}

export async function overview(req, res) {
  const dataset = await datasetOf(req);
  const [data, models] = await Promise.all([
    edaFor(dataset), trainedModels({ user: req.user.id, dataset: dataset._id }),
  ]);
  const byRmse = (list) => [...list].sort((a, b) => a.metrics.rmse - b.metrics.rmse);
  const baselines = models.filter((m) => m.kind === 'baseline');
  const forecast = baselines.filter((m) => m.task === 'forecast');
  const lstm = byRmse(models.filter((m) => m.kind === 'lstm'))[0] ?? null;
  let lstmDetail = null;
  if (lstm) lstmDetail = await ml(`/models/${lstm.modelId}`, { method: 'GET' }).catch(() => null);
  res.json({
    records: data.totalRows,
    summary: data.summary,
    daily: data.daily,
    monthly: data.monthly,
    scatter: data.scatter,
    powerCurve: data.powerCurve,
    models,
    bestModel: byRmse(forecast.length ? forecast : baselines)[0] ?? null,
    averageError: models.length ? models.reduce((s, m) => s + m.metrics.mae, 0) / models.length : null,
    lstm,
    lstmHistory: lstmDetail?.history ?? [],
  });
}

async function detect(req) {
  const dataset = await datasetOf(req);
  const s = req.user.settings;
  const options = { zThreshold: s.zThreshold, ratioThreshold: s.ratioThreshold, minDuration: s.minDuration };
  const result = await ml('/maintenance', {
    body: { path: dataset.filePath, mapping: dataset.mapping, options },
  });
  return { dataset, result };
}

export async function anomalies(req, res) {
  const { dataset, result } = await detect(req);
  const { counts, settings, insights, episodes } = result;
  await AnomalyReport.findOneAndUpdate(
    { user: req.user.id, dataset: dataset._id },
    { counts, settings, insights, episodes: episodes.slice(0, 50) },
    { upsert: true },
  );
  const category = req.query.category;
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const events = category ? result.events.filter((e) => e.category === category) : result.events;
  res.json({ ...result, events: events.slice((page - 1) * 20, page * 20), totalEvents: events.length, page,
    episodes: episodes.slice(0, 25) });
}

export async function insights(req, res) {
  const { result } = await detect(req);
  res.json({ insights: result.insights, counts: result.counts });
}

export { detect, datasetOf, edaFor };

export async function summaryData(req) {
  const dataset = await datasetOf(req);
  const [preprocessing, models] = await Promise.all([
    PreprocessingJob.findOne({ user: req.user.id, dataset: dataset._id }).sort({ createdAt: -1 }),
    trainedModels({ user: req.user.id, dataset: dataset._id }),
  ]);
  const trainingRuns = await ModelTrainingHistory.countDocuments({ user: req.user.id, dataset: dataset._id });
  return { dataset, preprocessing: preprocessing?.report ?? null, models, trainingRuns };
}
