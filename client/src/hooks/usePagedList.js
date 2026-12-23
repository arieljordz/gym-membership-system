import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api/axios.js";

/**
 * One page of a list from the server. Empty filters are left out, and changing
 * a filter goes back to page 1. `items` is null until the first answer.
 */
export default function usePagedList(path, filters, limit = 10) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const [at, setAt] = useState({ query, page: 1 });
  const page = at.query === query ? at.page : 1;
  const [state, setState] = useState({ items: null, meta: { page: 1, pages: 1, total: 0 }, error: null, loading: true });
  const latest = useRef(0);

  const setPage = useCallback((n) => setAt({ query, page: n }), [query]);

  const reload = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const { data } = await api.get(`${path}?${query}${query && "&"}page=${page}&limit=${limit}`);
      if (request !== latest.current) return;
      // The last item of the last page was just handled: show the page before.
      if (page > 1 && page > data.meta.pages) setPage(Math.max(1, data.meta.pages));
      else setState({ items: data.data, meta: data.meta, error: null, loading: false });
    } catch (error) {
      if (request === latest.current) setState((s) => ({ ...s, items: null, error, loading: false }));
    }
  }, [path, query, page, limit, setPage]);

  useEffect(() => {
    reload();
    return () => {
      latest.current += 1;
    };
  }, [reload]);

  return { ...state, setPage, reload };
}
