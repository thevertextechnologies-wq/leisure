import { useCallback, useEffect, useState } from "react";

export class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** The organization this tab is showing; the server refuses requests if another tab switched it. */
let companyId: string | null = null;
export const setCompanyId = (id: string | null) => (companyId = id);

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const file = body instanceof Blob ? body : null;
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": file ? "application/octet-stream" : "application/json" }),
      ...(body instanceof File ? { "x-file-name": encodeURIComponent(body.name.slice(-150)) } : {}),
      ...(companyId ? { "x-company-id": companyId } : {}),
    },
    body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
  }).catch(() => {
    throw new RequestError("Could not reach the server. Check your connection.", 0);
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Signed out, or the organization changed in another tab: start again from fresh state.
    if (companyId && (res.status === 401 || data?.code === "ORGANIZATION_CHANGED")) window.location.assign("/");
    throw new RequestError(data?.error ?? "Something went wrong", res.status);
  }
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

/** Loads a GET endpoint; reload() refetches while keeping the current data on screen. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>("GET", path).then(
      (data) => current && setState({ path, data }),
      (error) => current && setState({ path, error: errorText(error) }),
    );
    return () => void (current = false);
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined, reload };
}
