import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, COL } from "@/lib/firebase/admin";
import type { UserDoc } from "@/lib/types";

export const SESSION_COOKIE = "__crm_session";
export const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;
export const SESSIONS = "sessions";

export type SessionUser = UserDoc;

type SessionDoc = { uid: string; createdAtMs: number; expiresAtMs: number; revokedAt: string | null; ip: string; ua: string };

/** Only the SHA-256 of the random cookie token is stored, so a database read never yields a usable cookie. */
const sidOf = (token: string) => createHash("sha256").update(token).digest("hex");

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Cookie options shared by set and clear so the browser always replaces the same cookie. */
export const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" });

export async function createSession(uid: string, meta: { ip: string; ua: string }) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const doc: SessionDoc & { expiresAt: Date } = {
    uid, createdAtMs: now, expiresAtMs: now + SESSION_MAX_AGE_MS, expiresAt: new Date(now + SESSION_MAX_AGE_MS), // expiresAt: Firestore TTL field
    revokedAt: null, ip: meta.ip.slice(0, 64), ua: meta.ua.slice(0, 200),
  };
  await db().collection(SESSIONS).doc(sidOf(token)).set(doc);
  return token;
}

/** Revoke the one session identified by this cookie value. Idempotent. Returns the owning uid when known. */
export async function revokeSessionByToken(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const ref = db().collection(SESSIONS).doc(sidOf(token));
  const s = await ref.get();
  if (!s.exists) return null;
  const d = s.data() as SessionDoc;
  if (!d.revokedAt) await ref.update({ revokedAt: new Date().toISOString() });
  return d.uid;
}

/** Revoke every session of a user in one write: sessions created before this instant are invalid. */
export async function revokeAllSessions(uid: string) {
  await db().collection(COL.users).doc(uid).update({ sessionsValidFromMs: Date.now() });
}

async function loadUser(token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  try {
    const sref = await db().collection(SESSIONS).doc(sidOf(token)).get();
    if (!sref.exists) return null;
    const s = sref.data() as SessionDoc;
    if (s.revokedAt || s.expiresAtMs <= Date.now()) return null;
    const snap = await db().collection(COL.users).doc(s.uid).get();
    if (!snap.exists) return null;
    const u = snap.data() as UserDoc;
    if (!u.active) return null;
    if (u.sessionsValidFromMs && s.createdAtMs < u.sessionsValidFromMs) return null;
    return { ...u, uid: s.uid };
  } catch {
    return null;
  }
}

/** Authoritative user (role/permissions/active) is always read from Firestore, never from the client. One call per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => loadUser(await readSessionToken()));

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return u;
}
