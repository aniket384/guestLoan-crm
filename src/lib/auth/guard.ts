import "server-only";
import "@/lib/zod-config";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getSessionUser, type SessionUser } from "./session";
import { can } from "./permissions";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const forbidden = (m = "Forbidden") => new ApiError(403, m);
export const notFound = (m = "Not found") => new ApiError(404, m);
export const badRequest = (m: string, d?: unknown) => new ApiError(400, m, d);

export async function requireApiUser(...perms: string[]): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new ApiError(401, "Unauthenticated");
  for (const p of perms) if (!can(u, p)) throw forbidden(`Missing permission: ${p}`);
  return u;
}

export async function requireApiAdmin(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new ApiError(401, "Unauthenticated");
  if (u.role !== "ADMIN") throw forbidden("Admin only");
  return u;
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw badRequest("Invalid JSON body");
  }
  return parse(schema, json);
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new ApiError(400, "Validation failed", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response | object>) {
  return async (...args: A): Promise<Response> => {
    try {
      const out = await fn(...args);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message, details: e.details }, { status: e.status });
      if (e instanceof ZodError) return NextResponse.json({ error: "Validation failed" }, { status: 400 });
      console.error("API error", e);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}
