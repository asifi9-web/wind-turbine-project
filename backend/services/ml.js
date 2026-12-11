import { env } from '../config/env.js';
import { HttpError } from '../utils/http.js';

/** Call the Python service. `binary` returns a Buffer (PDF and CSV downloads). */
export async function ml(path, { method = 'POST', body, binary = false } = {}) {
  let res;
  try {
    res = await fetch(env.mlUrl + path, {
      method,
      headers: { 'x-api-key': env.mlKey, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new HttpError(502, 'The ML service is not reachable. Is it running?');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = typeof data.detail === 'string' ? data.detail : data.detail?.[0]?.msg;
    const status = [400, 404, 422].includes(res.status) ? res.status : 502;
    throw new HttpError(status, detail || 'The ML service reported an error');
  }
  return binary ? Buffer.from(await res.arrayBuffer()) : res.json();
}
