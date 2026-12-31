import { useCallback, useEffect, useRef, useState } from "react";
import serverWatch from "../api/serverWatch.js";

/**
 * Loads data when the page opens. `reload()` fetches again and keeps showing
 * the current data meanwhile. Data that was a saved copy, or incomplete because
 * the server was away, is loaded again when the server is back.
 */
export default function useLoad(fetcher) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const latest = useRef(0);
  const cancelRefresh = useRef(null);

  const reload = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    const missed = serverWatch.missedAnswers();
    cancelRefresh.current?.();
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fetcherRef.current();
      if (request !== latest.current) return;
      setState({ data, error: null, loading: false });
      if (serverWatch.missedAnswers() !== missed) cancelRefresh.current = serverWatch.onServerBack(reload);
    } catch (error) {
      if (request === latest.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    reload();
    return () => {
      latest.current += 1; // ignore answers that arrive after leaving the page
      cancelRefresh.current?.();
    };
  }, [reload]);

  return { ...state, reload };
}
