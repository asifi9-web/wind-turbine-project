import { z } from 'zod';
import {
  Dataset, ModelConfiguration, ModelTrainingHistory, Prediction, PreprocessingJob,
} from '../models/index.js';
import { ml } from '../services/ml.js';
import { sync, trainedModels } from '../services/training.js';
import { HttpError, log, owned, validate } from '../utils/http.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Select a dataset');
const preset = z.enum(['history', 'weather']).default('history');
const ALGORITHMS = ['linear_regression', 'decision_tree', 'random_forest', 'gradient_boosting'];

async function latestPrep(req, datasetId) {
  const dataset = await owned(Dataset, datasetId, req);
  const prep = await PreprocessingJob.findOne({ dataset: dataset._id, user: req.user.id }).sort({ createdAt: -1 });
  if (!prep) throw new HttpError(409, 'Run preprocessing on this dataset first');
  return { dataset, prep };
}

export async function preprocess(req, res) {
  const data = validate(z.object({
    datasetId: objectId,
    options: z.object({
      negativeStrategy: z.enum(['train_mean', 'zero', 'keep']),
      missingStrategy: z.enum(['drop', 'forward_fill']),
      testFraction: z.number().min(0.05).max(0.5),
      validationFraction: z.number().min(0.05).max(0.5),
    }).partial().default({}),
  }), req.body);
  const dataset = await owned(Dataset, data.datasetId, req);
  if (!dataset.valid) throw new HttpError(409, 'Fix the column mapping first');
  const report = await ml('/preprocess', {
    body: { path: dataset.filePath, mapping: dataset.mapping, options: data.options },
  });
  const job = await PreprocessingJob.create({
    user: req.user.id, dataset: dataset._id, processedId: report.processedId, report,
  });
  await log(req, 'preprocess.run', dataset.name);
  res.status(201).json(job);
}

export async function listPreprocessing(req, res) {
  const dataset = await owned(Dataset, req.query.datasetId, req);
  res.json(await PreprocessingJob.find({ dataset: dataset._id, user: req.user.id }).sort({ createdAt: -1 }).limit(10));
}

async function startTraining(req, res, kind, datasetId, endpoint, settings) {
  const { dataset, prep } = await latestPrep(req, datasetId);
  const active = await ModelTrainingHistory.find({ user: req.user.id, status: { $in: ['queued', 'running'] } });
  const synced = await Promise.all(active.map(sync));
  if (synced.filter((s) => ['queued', 'running'].includes(s.history.status)).length >= 2) {
    throw new HttpError(429, 'Two training jobs are already waiting. Let one finish first.');
  }
  const configuration = await ModelConfiguration.create({ user: req.user.id, dataset: dataset._id, kind, settings });
  const { jobId } = await ml(endpoint, { body: { processedId: prep.processedId, ...settings } });
  const history = await ModelTrainingHistory.create({
    user: req.user.id, dataset: dataset._id, configuration: configuration._id, kind, jobId,
  });
  await log(req, `${kind}.train`, dataset.name);
  res.status(202).json(history);
}

export async function trainBaselines(req, res) {
  const { datasetId, ...settings } = validate(z.object({
    datasetId: objectId,
    task: z.enum(['forecast', 'estimation']).default('forecast'),
    preset,
    algorithms: z.array(z.enum(ALGORITHMS)).min(1).default(ALGORITHMS),
    params: z.record(z.string(), z.record(z.string(), z.number())).default({}),
  }), req.body);
  await startTraining(req, res, 'baseline', datasetId, '/ml/train', settings);
}

export async function trainLstm(req, res) {
  const { datasetId, ...settings } = validate(z.object({
    datasetId: objectId,
    preset,
    epochs: z.number().int().min(1).max(200).default(30),
    batchSize: z.number().int().min(8).max(1024).default(32),
    patience: z.number().int().min(1).max(50).default(5),
  }), req.body);
  await startTraining(req, res, 'lstm', datasetId, '/lstm/train', settings);
}

export async function jobStatus(req, res) {
  const { history, live } = await sync(await owned(ModelTrainingHistory, req.params.id, req));
  res.json({ ...history.toObject(), live });
}

export async function lstmHistory(req, res) {
  const filter = { user: req.user.id, kind: 'lstm' };
  if (req.query.datasetId) filter.dataset = (await owned(Dataset, req.query.datasetId, req))._id;
  const items = await ModelTrainingHistory.find(filter).sort({ createdAt: -1 }).limit(20);
  const synced = await Promise.all(items.map(sync));
  res.json(synced.map((s) => s.history));
}

async function datasetFilter(req) {
  const filter = { user: req.user.id };
  if (req.query.datasetId) filter.dataset = (await owned(Dataset, req.query.datasetId, req))._id;
  return filter;
}

export async function listModels(req, res) {
  res.json(await trainedModels(await datasetFilter(req)));
}

export async function ownedModel(req, modelId) {
  const history = await ModelTrainingHistory.findOne({ user: req.user.id, 'models.modelId': modelId });
  if (!history) throw new HttpError(404, 'Model not found');
  return history;
}

export async function getModel(req, res) {
  await ownedModel(req, String(req.params.modelId));
  res.json(await ml(`/models/${encodeURIComponent(req.params.modelId)}`, { method: 'GET' }));
}

export async function compare(req, res) {
  const models = await trainedModels(await datasetFilter(req));
  const rank = (task) => models.filter((m) => m.task === task)
    .sort((a, b) => a.metrics.rmse - b.metrics.rmse)
    .map((m, i) => ({ ...m, rank: i + 1 }));
  const withPersistence = await ModelTrainingHistory
    .findOne({ ...(await datasetFilter(req)), status: 'completed', persistence: { $ne: null } })
    .sort({ createdAt: -1 });
  res.json({ forecast: rank('forecast'), estimation: rank('estimation'), persistence: withPersistence?.persistence ?? null });
}

async function runPrediction(req, res, kind) {
  const data = validate(z.object({
    modelId: z.string().regex(/^[a-f0-9]{32}$/, 'Select a trained model'),
    mode: z.enum(['manual', 'range']).default('manual'),
    payload: z.record(z.string(), z.any()),
  }), req.body);
  const history = await ownedModel(req, data.modelId);
  const model = history.models.find((m) => m.modelId === data.modelId);
  if (kind && model.kind !== kind) throw new HttpError(400, `Select an ${kind.toUpperCase()} model`);
  const result = await ml('/predict', { body: data });
  const saved = await Prediction.create({
    user: req.user.id, dataset: history.dataset, modelId: data.modelId, modelName: model.name,
    task: model.task, mode: data.mode, input: data.payload, points: result.points,
    metrics: result.metrics, notes: result.notes, level: result.level,
  });
  await log(req, 'predict', model.name);
  res.status(201).json(saved);
}

export const predict = (req, res) => runPrediction(req, res);
export const predictLstm = (req, res) => runPrediction(req, res, 'lstm');

export async function historyWindow(req, res) {
  const data = validate(z.object({ datasetId: objectId, end: z.string().min(10).max(30) }), req.body);
  const { prep } = await latestPrep(req, data.datasetId);
  res.json(await ml('/predict/window', { body: { processedId: prep.processedId, end: data.end } }));
}

export async function listPredictions(req, res) {
  res.json(await Prediction.find(await datasetFilter(req)).sort({ createdAt: -1 }).limit(100));
}

export async function deletePrediction(req, res) {
  await (await owned(Prediction, req.params.id, req)).deleteOne();
  res.json({ ok: true });
}
