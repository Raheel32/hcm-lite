import { useCallback, useEffect, useState } from "react";
import { api } from "./client.js";

// Loads one GET endpoint, or nothing when path is null. While a new path loads, the previous data stays on screen.
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) {
      setState({ data: null, error: null, loading: false });
      return undefined;
    }
    let current = true; // an answer that arrives after the path changed is ignored
    setState((s) => ({ ...s, error: null, loading: true }));
    api(path)
      .then((data) => current && setState({ data, error: null, loading: false }))
      .catch((error) => current && setState({ data: null, error, loading: false }));
    return () => { current = false; };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}
