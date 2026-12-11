import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', timeout: 200_000 });

export const tokenStore = {
  get: () => { try { return localStorage.getItem('token'); } catch { return null; } },
  set: (t) => { try { t ? localStorage.setItem('token', t) : localStorage.removeItem('token'); } catch { /* private mode */ } },
};

let onExpired = () => {};
export const setExpiredHandler = (fn) => { onExpired = fn; };

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
api.interceptors.response.use(undefined, (error) => {
  if (error.response?.status === 401 && !error.config.url.startsWith('/auth/login')) onExpired();
  error.message = error.response?.data?.message || 'The server could not be reached.';
  return Promise.reject(error);
});

export async function download(url, params, filename) {
  try {
    const { data } = await api.get(url, { params, responseType: 'blob' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(data);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (error) {
    // Error bodies arrive as blobs when responseType is blob.
    const text = await error.response?.data?.text?.();
    throw new Error(text ? JSON.parse(text).message : error.message);
  }
}
