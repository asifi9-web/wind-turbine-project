// Tests that need no database: routing, auth guard, input validation, CSV safety, ML client.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.MONGODB_URI ||= 'mongodb://127.0.0.1:27017/unused';
process.env.JWT_SECRET ||= 'test-secret';
process.env.ML_API_KEY ||= 'test-key';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:1';
process.env.STORAGE_DIR = (await import('node:fs')).mkdtempSync('/tmp/wt-test-');

const { app } = await import('../app.js');
const { toCsv } = await import('../utils/csv.js');
const { ml } = await import('../services/ml.js');
const { User, Dataset } = await import('../models/index.js');

let server;
let base;
before(() => new Promise((done) => {
  server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; done(); });
}));
after(() => server.close());

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('health check responds', async () => assert.equal((await fetch(`${base}/health`)).status, 200));

test('protected routes require a token', async () => {
  for (const path of ['/datasets', '/ml/models', '/maintenance/anomalies', '/reports/export', '/auth/profile']) {
    assert.equal((await fetch(base + path)).status, 401, path);
  }
});

test('a forged token is rejected', async () => {
  const res = await fetch(`${base}/datasets`, { headers: { authorization: 'Bearer abc.def.ghi' } });
  assert.equal(res.status, 401);
});

test('registration validates input before touching the database', async () => {
  const res = await post('/auth/register', { name: 'A', email: 'not-an-email', password: 'short' });
  assert.equal(res.status, 400);
});

test('login rejects operator injection', async () => {
  const res = await post('/auth/login', { email: { $ne: null }, password: 'password123' });
  assert.equal(res.status, 400);
});

test('CSV export neutralises formulas and quotes fields', () => {
  assert.equal(toCsv(['a', 'b'], [['=1+1', 'x,y'], [-5, null]]), "a,b\r\n'=1+1,\"x,y\"\r\n-5,");
});

test('an unreachable ML service gives a clear 502', async () => {
  await assert.rejects(ml('/health', { method: 'GET' }), { status: 502 });
});

test('schemas reject invalid documents', () => {
  assert.ok(new User({ name: 'x' }).validateSync().errors.email);
  assert.ok(new Dataset({ name: 'x' }).validateSync().errors.filePath);
});

test('ownership filters survive Mongoose query casting', async () => {
  const { ModelTrainingHistory } = await import('../models/index.js');
  const user = 'a'.repeat(24);
  const query = ModelTrainingHistory.find({ user, 'models.modelId': 'abc' });
  query.cast();
  assert.deepEqual(Object.keys(query.getFilter()).sort(), ['models.modelId', 'user']);
});

test('training results are held as plain objects on the history document', async () => {
  const { ModelTrainingHistory } = await import('../models/index.js');
  const id = 'a'.repeat(24);
  const doc = new ModelTrainingHistory({ user: id, dataset: id, configuration: id, kind: 'lstm', jobId: 'j' });
  doc.set({ status: 'completed', persistence: { rmse: 1 } });
  doc.models = [{ modelId: 'm1', metrics: { rmse: 2 } }];
  assert.equal(doc.validateSync(), undefined);
  assert.deepEqual([doc].flatMap((h) => h.models.map((m) => ({ ...m }))), [{ modelId: 'm1', metrics: { rmse: 2 } }]);
});
