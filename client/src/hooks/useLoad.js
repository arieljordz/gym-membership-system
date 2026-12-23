import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Loads data when the page opens. `reload()` fetches again and keeps showing
 * the current data meanwhile.
 */
export default function useLoad(fetcher) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const latest = useRef(0);

  const reload = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fetcherRef.current();
      if (request === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (request === latest.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    reload();
    return () => {
      latest.current += 1; // ignore answers that arrive after leaving the page
    };
  }, [reload]);

  return { ...state, reload };
}
