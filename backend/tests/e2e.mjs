// End-to-end check against a RUNNING stack (real MongoDB, API and ML service).
//   node tests/e2e.mjs /path/to/T1.csv
import assert from 'node:assert/strict';
import fs from 'node:fs';

const base = process.env.API_URL || 'http://localhost:5000/api';
const file = process.argv[2];
if (!file) throw new Error('Usage: node tests/e2e.mjs /path/to/T1.csv');
let token;

async function call(path, { method = 'GET', body, form, expect = 200, raw = false } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
    body: form ?? (body && JSON.stringify(body)),
  });
  const data = raw && res.ok ? Buffer.from(await res.arrayBuffer()) : await res.json();
  assert.equal(res.status, expect, `${method} ${path}: ${res.status} ${data.message ?? ''}`);
  console.log('ok', method, path.split('?')[0]);
  return data;
}

async function finished(job) {
  for (;;) {
    const state = await call(`/ml/jobs/${job._id}`);
    if (state.status === 'completed') return state;
    assert.notEqual(state.status, 'failed', state.message);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

const account = { name: 'E2E Test', email: `e2e-${Date.now()}@example.com`, password: 'e2e-password-1' };
token = (await call('/auth/register', { method: 'POST', body: account, expect: 201 })).token;
await call('/auth/login', { method: 'POST', body: account });
await call('/auth/profile');
await call('/auth/profile', { method: 'PUT', body: { settings: { theme: 'dark' } } });

const form = new FormData();
form.append('file', new Blob([fs.readFileSync(file)]), 'T1.csv');
const ds = await call('/datasets/upload', { method: 'POST', form, expect: 201 });
assert.equal(ds.valid, true);
await call('/datasets');
await call(`/datasets/${ds.id}`);
await call(`/datasets/${ds.id}/preview?size=5&sort=${encodeURIComponent('Wind Speed (m/s)')}&order=desc`);
await call(`/datasets/${ds.id}/mapping`, { method: 'PUT', body: { mapping: ds.mapping } });
await call('/preprocessing', { method: 'POST', body: { datasetId: ds.id }, expect: 201 });
await call(`/preprocessing?datasetId=${ds.id}`);
for (const path of ['overview', 'eda', 'correlation']) await call(`/analytics/${path}?datasetId=${ds.id}`);

const base1 = await finished(await call('/ml/train', {
  method: 'POST', body: { datasetId: ds.id, algorithms: ['linear_regression'] }, expect: 202 }));
const lstm = await finished(await call('/lstm/train', {
  method: 'POST', body: { datasetId: ds.id, epochs: 2, batchSize: 256 }, expect: 202 }));
assert.equal(lstm.models[0].trainableParameters, 32301);
await call(`/lstm/history?datasetId=${ds.id}`);
await call(`/ml/models?datasetId=${ds.id}`);
await call(`/ml/models/${lstm.models[0].modelId}`);
await call(`/ml/compare?datasetId=${ds.id}`);

const { sequence } = await call('/ml/window', { method: 'POST', body: { datasetId: ds.id, end: '2018-12-30T12:00' } });
await call('/ml/predict', { method: 'POST', body: { modelId: base1.models[0].modelId, payload: { sequence } }, expect: 201 });
await call('/lstm/predict', { method: 'POST', expect: 201, body: {
  modelId: lstm.models[0].modelId, mode: 'range', payload: { start: '2018-12-30T00:00', end: '2018-12-30T12:00' } } });
await call(`/ml/predictions?datasetId=${ds.id}`);
await call(`/maintenance/anomalies?datasetId=${ds.id}`);
await call(`/maintenance/insights?datasetId=${ds.id}`);
await call(`/reports/summary?datasetId=${ds.id}`);
const pdf = await call(`/reports/export?datasetId=${ds.id}&format=pdf`, { raw: true });
assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
for (const type of ['metrics', 'anomalies', 'predictions', 'cleaned']) {
  await call(`/reports/export?datasetId=${ds.id}&format=csv&type=${type}`, { raw: true });
}
await call('/activity');
await call(`/datasets/${ds.id}`, { method: 'DELETE' });
await call(`/datasets/${ds.id}`, { expect: 404 });
console.log('\nAll end-to-end checks passed.');
