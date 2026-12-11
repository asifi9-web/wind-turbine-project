import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';

/** GET a resource; pass url = null to skip. Stale responses are ignored. */
export function useApi(url, params) {
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(url) });
  const key = JSON.stringify([url, params]);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const run = ++latest.current;
    if (!url) { setState({ data: null, error: '', loading: false }); return; }
    setState((s) => ({ data: s.key === key ? s.data : null, error: '', loading: true, key }));
    try {
      const { data } = await api.get(url, { params });
      if (run === latest.current) setState({ data, error: '', loading: false, key });
    } catch (error) {
      if (run === latest.current) setState({ data: null, error: error.message, loading: false, key });
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

/** Wrap a submit action with busy and error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { return await fn(); } catch (e) { setError(e.message); return undefined; } finally { setBusy(false); }
  };
  return { busy, error, run };
}
