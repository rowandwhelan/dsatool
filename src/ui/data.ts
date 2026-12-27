import { useEffect, useState } from "preact/hooks";
import type { Item } from "../lib/types.ts";

const cache = new Map<string, Promise<unknown>>();

export function load<T>(path: string): Promise<T> {
  let request = cache.get(path) as Promise<T> | undefined;
  if (!request) {
    request = fetch(`/data/${path}`).then((res) => {
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<T>;
    });
    request.catch(() => cache.delete(path));
    cache.set(path, request);
  }
  return request;
}

export interface Loaded<T> {
  data: T | null;
  failed: boolean;
  retry: () => void;
}

/** Loads one or more data files. A null path waits. Old data stays while a new path loads. */
export function useData<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; failed: boolean }>({ path: null, data: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    let current = true;
    load<T>(path).then(
      (data) => current && setState({ path, data, failed: false }),
      () => current && setState({ path, data: null, failed: true }),
    );
    return () => void (current = false);
  }, [path, attempt]);
  return {
    data: state.data,
    failed: state.failed && state.path === path,
    retry: () => {
      setState((s) => ({ ...s, failed: false }));
      setAttempt((n) => n + 1);
    },
  };
}

export function useItems() {
  const items = useData<Item[]>("items.json");
  return { ...items, byId: items.data && new Map(items.data.map((i) => [i.id, i])) };
}

/** Keeps one value in the address bar, so that a page can be shared and the back button works. */
export function useParam(name: string): [string | null, (value: string | null) => void] {
  const read = () => new URLSearchParams(location.search).get(name);
  const [value, setValue] = useState(read);
  useEffect(() => {
    const sync = () => setValue(read());
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  return [
    value,
    (next) => {
      const url = new URL(location.href);
      if (next === null) url.searchParams.delete(name);
      else url.searchParams.set(name, next);
      history.pushState(null, "", url);
      setValue(next);
    },
  ];
}
