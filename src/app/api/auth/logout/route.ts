import { NextResponse } from "next/server";
import { SESSION_COOKIE, cookieOptions, readSessionToken, revokeSessionByToken } from "@/lib/auth/session";
import { db, COL } from "@/lib/firebase/admin";
import { audit } from "@/lib/services/base";

/** Revokes the session server-side (a copied cookie stops working immediately), then clears the cookie. Idempotent. */
export async function POST() {
  const uid = await revokeSessionByToken(await readSessionToken()).catch(() => null);
  if (uid) {
    const u = (await db().collection(COL.users).doc(uid).get()).data();
    await audit({ uid, name: u?.name ?? uid, role: u?.role ?? "" }, "auth.logout", "user", uid, "Signed out").catch(() => {});
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
  return res;
}
