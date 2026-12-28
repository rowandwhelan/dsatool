import { useEffect, useMemo, useState } from "preact/hooks";
import type { Item } from "../lib/types.ts";

const cache = new Map<string, Promise<unknown>>();
/** Files that have arrived. The build puts the first ones in the page, so they are here from the start. */
const ready = new Map<string, unknown>();
function peek<T>(path: string | null): T | null {
  if (!path) return null;
  if (!ready.has(path)) {
    const element = document.querySelector(`script[data-file="${path}"]`);
    if (!element) return null;
    ready.set(path, JSON.parse(element.textContent!));
  }
  return ready.get(path) as T;
}

export function load<T>(path: string): Promise<T> {
  const here = peek<T>(path);
  if (here !== null) return Promise.resolve(here);
  let request = cache.get(path) as Promise<T> | undefined;
  if (!request) {
    request = fetch(`/data/${path}`).then((res) => {
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json().then((data: T) => {
        if (data == null) throw new Error("Missing data");
        ready.set(path, data);
        return data;
      });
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

/** Loads one or more data files. A null path waits. Only return data for the requested path. */
export function useData<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; failed: boolean }>({
    path: null,
    data: null,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path || peek(path) !== null) return;
    let current = true;
    load<T>(path).then(
      (data) => current && setState({ path, data, failed: false }),
      () => current && setState({ path, data: null, failed: true }),
    );
    return () => void (current = false);
  }, [path, attempt]);
  return {
    data: (state.path === path ? state.data : null) ?? peek<T>(path),
    failed: state.failed && state.path === path,
    retry: () => {
      setState((s) => ({ ...s, failed: false }));
      setAttempt((n) => n + 1);
    },
  };
}

export function useItems() {
  const items = useData<Item[]>("items.json");
  const byId = useMemo(() => items.data && new Map(items.data.map((i) => [i.id, i])), [items.data]);
  return { ...items, byId };
}

/** Keeps one value in the address bar, so that a page can be shared and the back button works. */
export function useParam(name: string, replace = false): [string | null, (value: string | null) => void] {
  // Read from the current URL on every render. The parameter name itself
  // can change when switching between comparison groups.
  const [, refresh] = useState(0);
  const sync = () => refresh((n) => n + 1);
  useEffect(() => {
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  return [
    new URLSearchParams(location.search).get(name),
    (next) => {
      const url = new URL(location.href);
      if (next === null) url.searchParams.delete(name);
      else url.searchParams.set(name, next);
      if (url.href === location.href) return;
      if (replace) history.replaceState(history.state, "", url);
      else history.pushState(null, "", url);
      sync();
    },
  ];
}

export function useOption<T extends string>(name: string, choices: readonly T[], initial: T): [T, (v: T) => void] {
  const [raw, write] = useParam(name, true);
  return [choices.find((v) => v === raw) ?? initial, write];
}
