import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setExpiredHandler, tokenStore } from '../services/api';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetIdState] = useState(stored('datasetId') || '');
  const [theme, setThemeState] = useState(stored('theme') || 'light');

  const logout = useCallback(() => { tokenStore.set(null); setUser(null); setDatasets([]); }, []);
  const setDatasetId = useCallback((id) => { setDatasetIdState(id); store('datasetId', id); }, []);

  const refreshDatasets = useCallback(async () => {
    const { data } = await api.get('/datasets');
    setDatasets(data);
    setDatasetIdState((current) => (data.some((d) => d.id === current) ? current : data[0]?.id || ''));
    return data;
  }, []);

  const signedIn = useCallback((profile) => {
    setUser(profile);
    setThemeState(profile.settings.theme);
    refreshDatasets().catch(() => {});
  }, [refreshDatasets]);

  useEffect(() => {
    setExpiredHandler(logout);
    if (!tokenStore.get()) { setReady(true); return; }
    api.get('/auth/profile').then(({ data }) => signedIn(data)).catch(() => {}).finally(() => setReady(true));
  }, [logout, signedIn]);

  useEffect(() => { document.documentElement.dataset.theme = theme; store('theme', theme); }, [theme]);

  const setTheme = (next) => {
    setThemeState(next);
    if (user) api.put('/auth/profile', { settings: { theme: next } }).then(({ data }) => setUser(data)).catch(() => {});
  };

  const authenticate = async (path, body) => {
    const { data } = await api.post(path, body);
    tokenStore.set(data.token);
    signedIn(data.user);
  };

  return (
    <AppContext.Provider value={{
      user, setUser, ready, logout, authenticate, theme, setTheme,
      datasets, datasetId, setDatasetId, refreshDatasets, dataset: datasets.find((d) => d.id === datasetId),
    }}>
      {children}
    </AppContext.Provider>
  );
}
