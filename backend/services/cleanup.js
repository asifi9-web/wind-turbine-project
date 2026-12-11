import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import {
  AnomalyReport, ModelConfiguration, ModelTrainingHistory, Prediction, PreprocessingJob,
} from '../models/index.js';
import { ml } from './ml.js';

/** Remove everything derived from a dataset (used on delete and on file replacement). */
export async function removeDerived(datasetId) {
  const histories = await ModelTrainingHistory.find({ dataset: datasetId });
  for (const model of histories.flatMap((h) => h.models)) {
    await ml(`/models/${model.modelId}`, { method: 'DELETE' }).catch((e) => console.error(e.message));
  }
  for (const job of await PreprocessingJob.find({ dataset: datasetId })) {
    if (/^[a-f0-9]+$/.test(job.processedId)) {
      await fs.rm(path.join(env.storageDir, 'processed', job.processedId), { recursive: true, force: true });
    }
  }
  await Promise.all([ModelTrainingHistory, ModelConfiguration, Prediction, PreprocessingJob, AnomalyReport]
    .map((M) => M.deleteMany({ dataset: datasetId })));
}
