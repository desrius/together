import { createAuthClient } from "@desrius/auth-client";

const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
export const auth = createAuthClient(isLocal ? "http://localhost:8788" : "https://auth.imantas.de");

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly current?: unknown) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await auth.authenticatedFetch(path, {
    method,
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.status === 401) {
    location.assign(auth.loginUrl());
    return new Promise<T>(() => {});
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; current?: unknown } }).error ?? {};
    throw new ApiError(response.status, error.code ?? "error", error.message ?? `Anfrage fehlgeschlagen (${response.status})`, error.current);
  }
  return payload as T;
}

export async function socketUrl(spaceId: string) {
  const token = await auth.accessToken();
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}/api/spaces/${encodeURIComponent(spaceId)}/ws?token=${encodeURIComponent(token)}`;
}
