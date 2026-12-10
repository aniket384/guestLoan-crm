"use client";
import { toast } from "@/components/ui/toast";

export class ApiClientError extends Error {
  constructor(public status: number, message: string, public details?: { path: string; message: string }[]) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? await res.json() : null;
  if (res.status === 401 && !path.startsWith("/api/auth")) {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
    throw new ApiClientError(401, "Session expired");
  }
  if (!res.ok) {
    const msg = data?.details?.[0] ? `${data.details[0].path ? data.details[0].path + ": " : ""}${data.details[0].message}` : data?.error ?? "Request failed";
    throw new ApiClientError(res.status, msg, data?.details);
  }
  return data as T;
}

/** Runs an action, shows a toast on success/failure and returns true when it succeeded. */
export async function act(fn: () => Promise<unknown>, success?: string): Promise<boolean> {
  try {
    await fn();
    if (success) toast.success(success);
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Something went wrong");
    return false;
  }
}
