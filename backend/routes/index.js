import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as auth from '../controllers/auth.js';
import * as data from '../controllers/datasets.js';
import * as ml from '../controllers/ml.js';
import * as analytics from '../controllers/analytics.js';
import * as reports from '../controllers/reports.js';
import { requireAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

export const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many attempts. Try again in a few minutes.' } });

router.post('/auth/register', limiter, auth.register);
router.post('/auth/login', limiter, auth.login);

router.use(requireAuth); // everything below needs a valid token

router.get('/auth/profile', auth.profile);
router.put('/auth/profile', auth.updateProfile);
router.put('/auth/password', limiter, auth.changePassword);
router.get('/activity', auth.activity);

router.post('/datasets/upload', upload, data.uploadDataset);
router.get('/datasets', data.listDatasets);
router.get('/datasets/:id', data.getDataset);
router.get('/datasets/:id/preview', data.previewDataset);
router.put('/datasets/:id/mapping', data.updateMapping);
router.put('/datasets/:id/file', upload, data.replaceDataset);
router.delete('/datasets/:id', data.deleteDataset);

router.post('/preprocessing', ml.preprocess);
router.get('/preprocessing', ml.listPreprocessing);

router.get('/analytics/overview', analytics.overview);
router.get('/analytics/eda', analytics.eda);
router.get('/analytics/correlation', analytics.correlation);

router.post('/ml/train', ml.trainBaselines);
router.get('/ml/jobs/:id', ml.jobStatus);
router.get('/ml/models', ml.listModels);
router.get('/ml/models/:modelId', ml.getModel);
router.get('/ml/compare', ml.compare);
router.post('/ml/predict', ml.predict);
router.post('/ml/window', ml.historyWindow);
router.get('/ml/predictions', ml.listPredictions);
router.delete('/ml/predictions/:id', ml.deletePrediction);

router.post('/lstm/train', ml.trainLstm);
router.get('/lstm/history', ml.lstmHistory);
router.post('/lstm/predict', ml.predictLstm);

router.get('/maintenance/anomalies', analytics.anomalies);
router.get('/maintenance/insights', analytics.insights);

router.get('/reports/summary', reports.summary);
router.get('/reports/export', reports.exportReport);
