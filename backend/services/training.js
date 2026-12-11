import { ModelTrainingHistory } from '../models/index.js';
import { ml } from './ml.js';

const summary = (m) => ({
  modelId: m.modelId, kind: m.kind, algorithm: m.algorithm, name: m.name, task: m.task, preset: m.preset,
  features: m.features, params: m.params, metrics: m.metrics, trainSamples: m.trainSamples,
  trainableParameters: m.trainableParameters, epochsRun: m.epochsRun, createdAt: m.createdAt,
});

/** Pull the latest state of a training job from the ML service and persist it. */
export async function sync(history) {
  if (['completed', 'failed'].includes(history.status)) return { history, live: null };
  let job;
  try {
    job = await ml(`/jobs/${history.jobId}`, { method: 'GET' });
  } catch (error) {
    if (error.status !== 404) return { history, live: null };
    history.set({ status: 'failed', message: 'The ML service restarted before the job finished' });
    await history.save();
    return { history, live: null };
  }
  history.set({ status: job.status, progress: job.progress, message: job.message });
  if (job.status === 'completed') {
    const models = history.kind === 'lstm' ? [job.result] : job.result.models;
    history.models = models.map(summary);
    history.persistence = job.result.persistence;
  }
  await history.save();
  return { history, live: job.status === 'running' ? job.result : null };
}

export async function syncPending(filter) {
  const pending = await ModelTrainingHistory.find({ ...filter, status: { $in: ['queued', 'running'] } });
  await Promise.all(pending.map(sync));
}

export async function trainedModels(filter) {
  await syncPending(filter);
  const done = await ModelTrainingHistory.find({ ...filter, status: 'completed' }).sort({ createdAt: -1 });
  // Newest model for each algorithm, task and feature set.
  const latest = new Map();
  for (const model of done.flatMap((h) => h.models.map((m) => ({ ...m, datasetId: String(h.dataset) })))) {
    const key = [model.datasetId, model.algorithm, model.task, model.preset].join('|');
    if (!latest.has(key)) latest.set(key, model);
  }
  return [...latest.values()];
}
