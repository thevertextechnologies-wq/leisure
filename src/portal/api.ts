import { t, tServer } from "./i18n";
import { useCallback, useEffect, useState } from "react";

export class RequestError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

/** The organization this tab is showing; the server refuses requests if another tab switched it. */
let companyId: string | null = null;
export const setCompanyId = (id: string | null) => (companyId = id);

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** No answer: the connection dropped, or the server was unreachable. The change may or may not have been saved. */
const isLost = (error: unknown) => error instanceof RequestError && (error.status === 0 || error.status === 502 || error.status === 504 || error.code === "IN_PROGRESS");

/** Changes on their way, and the keys of changes that got no answer. */
const running = new Map<string, Promise<unknown>>();
const unanswered = new Map<string, string>();

async function send<T>(method: string, path: string, body: unknown, key: string | undefined, timeout: number): Promise<T> {
  const file = body instanceof Blob ? body : null;
  const res = await fetch(`/api/v1${path}`, {
    method,
    signal: AbortSignal.timeout(timeout),
    headers: {
      ...(body === undefined ? {} : { "content-type": file ? "application/octet-stream" : "application/json" }),
      ...(body instanceof File ? { "x-file-name": encodeURIComponent(body.name.slice(-150)) } : {}),
      ...(companyId ? { "x-company-id": companyId } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
  }).catch(() => {
    throw new RequestError(t("Could not reach the server. Check your connection."), 0);
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Signed out, or the organization changed in another tab: start again from fresh state.
    if (companyId && (res.status === 401 || data?.code === "ORGANIZATION_CHANGED")) window.location.assign("/");
    throw new RequestError(data?.error ? tServer(data.error) : t("Something went wrong"), res.status, data?.code);
  }
  return data as T;
}

/**
 * Calls the server. A lost connection is retried by itself. Every change carries a key, so the server
 * saves it once, also after a double click or when the user presses the button again.
 */
export function api<T = unknown>(method: string, path: string, body?: unknown, { retry = true, timeout = body instanceof Blob ? 120_000 : 25_000 } = {}): Promise<T> {
  const isChange = method !== "GET";
  const signature = `${method} ${path} ${body instanceof Blob ? `${body.size} ${body instanceof File ? `${body.name} ${body.lastModified}` : ""}` : JSON.stringify(body)}`;
  const same = isChange && running.get(signature);
  if (same) return same as Promise<T>;

  const key = isChange && retry ? (unanswered.get(signature) ?? crypto.randomUUID()) : undefined;
  const attempts = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await send<T>(method, path, body, key, timeout);
        unanswered.delete(signature);
        return data;
      } catch (error) {
        if (!isLost(error)) {
          unanswered.delete(signature);
          throw error;
        }
        if (key) unanswered.set(signature, key);
        if (!retry || attempt >= 2) throw error;
        await wait(500 * 2 ** attempt);
      }
    }
  };
  if (!isChange) return attempts();
  const call = attempts().finally(() => running.delete(signature));
  running.set(signature, call);
  return call;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : t("Something went wrong"));

/** What was loaded before, so a screen opens at once and then refreshes. In memory only: it is gone after signing out. */
const cache = new Map<string, unknown>();
const warming = new Map<string, Promise<unknown>>();
function remember<T>(path: string, data: T) {
  cache.delete(path);
  cache.set(path, data);
  if (cache.size > 80) cache.delete(cache.keys().next().value!);
  return data;
}
/** Starts loading before the screen opens, for example when the pointer reaches its menu item. */
export function prefetch(path: string) {
  if (warming.has(path)) return;
  const load = api("GET", path).then((data) => remember(path, data));
  warming.set(path, load);
  void load.catch(() => {}).finally(() => setTimeout(() => warming.delete(path), 3000));
}

/**
 * Loads a GET endpoint; reload() refetches while keeping the current data on screen.
 * Use `fresh` where the data fills a form, so nobody edits and saves an old copy.
 */
export function useApi<T>(path: string, { fresh = false } = {}) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    const load = (!fresh && version === 0 && (warming.get(path) as Promise<T> | undefined)) || api<T>("GET", path).then((data) => remember(path, data));
    load.then(
      (data) => current && setState({ path, data }),
      // A failed refresh keeps what is already on screen.
      (error) => current && setState((old) => ({ path, data: old.path === path ? old.data : undefined, error: errorText(error) })),
    );
    return () => void (current = false);
  }, [path, version, fresh]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const own = state.path === path ? state : undefined;
  return { data: own?.data ?? (fresh ? undefined : (cache.get(path) as T | undefined)), error: own?.error, reload };
}

/** Seconds between two refreshes of the screens with live graphs. */
export const LIVE = 15;

/** Quietly refreshes while the tab is visible. */
export function usePolling(reload: () => void, seconds: number) {
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && reload(), seconds * 1000);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", reload);
    };
  }, [reload, seconds]);
}
