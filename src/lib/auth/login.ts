import "server-only";
import { NextResponse } from "next/server";
import { db, COL } from "@/lib/firebase/admin";
import { ApiError } from "@/lib/auth/guard";
import { SESSION_COOKIE, SESSION_MAX_AGE_MS, cookieOptions, createSession } from "@/lib/auth/session";
import { audit } from "@/lib/services/base";
import { clientIp } from "@/lib/auth/rate-limit";
import type { UserDoc } from "@/lib/types";

/** Shared by both sign-in endpoints: checks the CRM profile, opens a server-side session, sets the cookie. */
export async function establishSession(uid: string, req: Request) {
  const snap = await db().collection(COL.users).doc(uid).get();
  if (!snap.exists) throw new ApiError(403, "No CRM profile for this account");
  const u = snap.data() as UserDoc;
  if (!u.active) throw new ApiError(403, "Account is deactivated. Contact your administrator.");
  const token = await createSession(uid, { ip: clientIp(req), ua: req.headers.get("user-agent") ?? "" });
  await audit({ uid, name: u.name, role: u.role }, "auth.login", "user", uid, `${u.name} signed in`, { ip: clientIp(req) });
  const res = NextResponse.json({ ok: true, role: u.role });
  res.cookies.set(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MAX_AGE_MS / 1000 });
  return res;
}
