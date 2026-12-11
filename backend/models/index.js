import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const Mixed = Schema.Types.Mixed;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });
const opts = { timestamps: true, minimize: false };

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  settings: {
    theme: { type: String, enum: ['light', 'dark'], default: 'light' },
    zThreshold: { type: Number, default: 3.5, min: 1, max: 20 },
    ratioThreshold: { type: Number, default: 0.7, min: 0.05, max: 0.99 },
    minDuration: { type: Number, default: 6, min: 2, max: 1000 },
  },
}, opts));

export const Dataset = model('Dataset', new Schema({
  user: ref('User'),
  name: { type: String, required: true, maxlength: 200 },
  filePath: { type: String, required: true }, // the CSV stays on disk
  sizeBytes: { type: Number, required: true, min: 1 },
  mapping: { type: Mixed, required: true },
  valid: { type: Boolean, default: false },
}, opts));

export const DatasetMetadata = model('DatasetMetadata', new Schema({
  user: ref('User'),
  dataset: { ...ref('Dataset'), unique: true },
  profile: { type: Mixed, required: true },
}, opts), 'datasetmetadata');

export const PreprocessingJob = model('PreprocessingJob', new Schema({
  user: ref('User'),
  dataset: ref('Dataset'),
  processedId: { type: String, required: true },
  report: { type: Mixed, required: true },
}, opts));

export const ModelConfiguration = model('ModelConfiguration', new Schema({
  user: ref('User'),
  dataset: ref('Dataset'),
  kind: { type: String, enum: ['baseline', 'lstm'], required: true },
  settings: { type: Mixed, required: true },
}, opts));

export const ModelTrainingHistory = model('ModelTrainingHistory', new Schema({
  user: ref('User'),
  dataset: ref('Dataset'),
  configuration: ref('ModelConfiguration'),
  kind: { type: String, enum: ['baseline', 'lstm'], required: true },
  jobId: { type: String, required: true },
  status: { type: String, enum: ['queued', 'running', 'completed', 'failed'], default: 'queued' },
  progress: { type: Number, default: 0 },
  message: { type: String, default: '' },
  models: { type: [Mixed], default: [] },
  persistence: { type: Mixed, default: null },
}, opts));

export const Prediction = model('Prediction', new Schema({
  user: ref('User'),
  dataset: ref('Dataset'),
  modelId: { type: String, required: true },
  modelName: { type: String, required: true },
  task: { type: String, required: true },
  mode: { type: String, enum: ['manual', 'range'], required: true },
  input: Mixed,
  points: { type: [Mixed], required: true },
  metrics: Mixed,
  notes: [String],
  level: Number,
}, opts));

export const AnomalyReport = model('AnomalyReport', new Schema({
  user: ref('User'),
  dataset: ref('Dataset'),
  settings: Mixed,
  counts: Mixed,
  insights: [Mixed],
  episodes: [Mixed],
}, opts));

export const ActivityLog = model('ActivityLog', new Schema({
  user: ref('User'),
  action: { type: String, required: true },
  detail: { type: String, default: '' },
}, opts));
