import { t, tServer } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { hasDraft, isEditing } from "./editing";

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
    // Signed out, or the organization changed in another tab: start again from fresh state. Not while something
    // is being filled in: then the form shows the message, and what was typed stays.
    if (companyId && !hasDraft() && (res.status === 401 || data?.code === "ORGANIZATION_CHANGED")) window.location.assign("/");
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
        if (isChange && !path.endsWith("/read")) announceChange();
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

/** After a change everything else on the screen is loaded again too: counts, lists and graphs. */
let changedAt = 0;
let announcing: ReturnType<typeof setTimeout> | undefined;
const screens = new Set<() => void>();
function announceChange() {
  changedAt = performance.now();
  clearTimeout(announcing);
  announcing = setTimeout(() => screens.forEach((refresh) => refresh()), 400);
}
/** Requests on their way or just answered, per path. One that began before the last change may bring old data. */
const asked = new Map<string, { at: number; load: Promise<unknown>; done: boolean }>();
function get<T>(path: string) {
  const last = asked.get(path);
  if (last && !last.done && last.at > changedAt) return last.load as Promise<T>;
  const load = api<T>("GET", path).then((data) => remember(path, data));
  const entry = { at: performance.now(), load, done: false };
  asked.set(path, entry);
  void load.catch(() => {}).finally(() => (entry.done = true));
  return load;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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

/** Seconds between two quiet refreshes of what is on the screen. */
export const LIVE = 15;

/**
 * Loads a GET endpoint and keeps it up to date by itself, but never while somebody fills in a form.
 * reload() refetches at once, with the current data still on screen.
 * Use `fresh` where the data fills a form, so nobody edits and saves an old copy: it is loaded once.
 * `every` is in seconds, 0 for never; `always` goes on during an entry, for messages and counts.
 */
export function useApi<T>(path: string, { fresh = false, every = fresh ? 0 : LIVE, always = false }: { fresh?: boolean; every?: number; always?: boolean } = {}) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    const load = (!fresh && version === 0 && (warming.get(path) as Promise<T> | undefined)) || get<T>(path);
    load.then(
      // The same answer again changes nothing, so the screen does not draw anew.
      (data) => current && setState((old) => (old.path === path && !old.error && old.data !== undefined && same(old.data, data) ? old : { path, data })),
      // A failed refresh keeps what is already on screen.
      (error) => current && setState((old) => ({ path, data: old.path === path ? old.data : undefined, error: errorText(error) })),
    );
    return () => void (current = false);
  }, [path, version, fresh]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  usePolling(reload, every, always);
  useEffect(() => {
    if (!every) return;
    const refresh = () => { if ((asked.get(path)?.at ?? 0) < changedAt && (always || !isEditing())) reload(); };
    screens.add(refresh);
    return () => void screens.delete(refresh);
  }, [path, every, always, reload]);
  const own = state.path === path ? state : undefined;
  return { data: own?.data ?? (fresh ? undefined : (cache.get(path) as T | undefined)), error: own?.error, reload };
}

/** Quietly refreshes while the tab is visible, and when somebody comes back to it or is online again. Not during an entry, unless `always`. */
export function usePolling(reload: () => void, seconds: number, always = false) {
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; });
  useEffect(() => {
    if (!seconds) return;
    let last = Date.now();
    const refresh = () => {
      // Coming back to a tab gives several of these at once.
      if (document.visibilityState !== "visible" || Date.now() - last < 1000 || (!always && isEditing())) return;
      last = Date.now();
      latest.current();
    };
    const timer = setInterval(refresh, seconds * 1000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [seconds, always]);
}
