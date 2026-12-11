import fs from 'node:fs/promises';
import { z } from 'zod';
import { Dataset, DatasetMetadata } from '../models/index.js';
import { removeDerived } from '../services/cleanup.js';
import { ml } from '../services/ml.js';
import { HttpError, log, owned, validate } from '../utils/http.js';

const view = (d, meta) => ({
  id: d.id, name: d.name, sizeBytes: d.sizeBytes, mapping: d.mapping, valid: d.valid,
  createdAt: d.createdAt, updatedAt: d.updatedAt, ...(meta !== undefined && { profile: meta?.profile }),
});

async function profileFile(filePath, mapping) {
  try {
    return await ml('/datasets/profile', { body: { path: filePath, mapping } });
  } catch (error) {
    await fs.rm(filePath, { force: true });
    throw error;
  }
}

async function save(dataset, profile) {
  dataset.mapping = profile.mapping;
  dataset.valid = profile.valid;
  await dataset.save();
  const meta = await DatasetMetadata.findOneAndUpdate(
    { dataset: dataset._id }, { user: dataset.user, profile }, { upsert: true, returnDocument: 'after' },
  );
  return view(dataset, meta);
}

export async function uploadDataset(req, res) {
  if (!req.file) throw new HttpError(400, 'Choose a CSV file to upload');
  const profile = await profileFile(req.file.path);
  const dataset = new Dataset({
    user: req.user.id, name: req.file.originalname.slice(0, 200), filePath: req.file.path,
    sizeBytes: req.file.size, mapping: profile.mapping,
  });
  const result = await save(dataset, profile);
  await log(req, 'dataset.upload', dataset.name);
  res.status(201).json(result);
}

export async function replaceDataset(req, res) {
  if (!req.file) throw new HttpError(400, 'Choose a CSV file to upload');
  let dataset;
  try {
    dataset = await owned(Dataset, req.params.id, req);
  } catch (error) {
    await fs.rm(req.file.path, { force: true });
    throw error;
  }
  const profile = await profileFile(req.file.path);
  await removeDerived(dataset._id);
  await fs.rm(dataset.filePath, { force: true });
  dataset.set({ name: req.file.originalname.slice(0, 200), filePath: req.file.path, sizeBytes: req.file.size });
  const result = await save(dataset, profile);
  await log(req, 'dataset.replace', dataset.name);
  res.json(result);
}

export async function listDatasets(req, res) {
  const items = await Dataset.find({ user: req.user.id }).sort({ createdAt: -1 });
  res.json(items.map((d) => view(d)));
}

export async function getDataset(req, res) {
  const dataset = await owned(Dataset, req.params.id, req);
  res.json(view(dataset, await DatasetMetadata.findOne({ dataset: dataset._id })));
}

export async function updateMapping(req, res) {
  const column = z.string().min(1);
  const { mapping } = validate(z.object({
    mapping: z.object({
      timestamp: column, active_power: column, wind_speed: column, theoretical_power: column, wind_direction: column,
    }),
  }), req.body);
  const dataset = await owned(Dataset, req.params.id, req);
  const profile = await ml('/datasets/profile', { body: { path: dataset.filePath, mapping } });
  if (!profile.valid) throw new HttpError(400, profile.problems[0]);
  await removeDerived(dataset._id);
  await log(req, 'dataset.mapping', dataset.name);
  res.json(await save(dataset, profile));
}

export async function previewDataset(req, res) {
  const q = validate(z.object({
    page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(200).default(25),
    search: z.string().max(100).default(''), sort: z.string().max(200).default(''),
    order: z.enum(['asc', 'desc']).default('asc'),
  }), req.query);
  const dataset = await owned(Dataset, req.params.id, req);
  res.json(await ml('/datasets/preview', { body: { path: dataset.filePath, ...q } }));
}

export async function deleteDataset(req, res) {
  const dataset = await owned(Dataset, req.params.id, req);
  await removeDerived(dataset._id);
  await DatasetMetadata.deleteMany({ dataset: dataset._id });
  await fs.rm(dataset.filePath, { force: true });
  await dataset.deleteOne();
  await log(req, 'dataset.delete', dataset.name);
  res.json({ ok: true });
}
