import { NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth } from "@/lib/firebase/admin";
import { ApiError, handle, parseBody } from "@/lib/auth/guard";
import { establishSession } from "@/lib/auth/login";
import { clientIp, reserveLoginAttempt } from "@/lib/auth/rate-limit";
import { audit } from "@/lib/services/base";

const body = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) });
const GENERIC = "Invalid email or password";

/** Identity Toolkit REST endpoint (emulator-aware). The public web API key is the only credential needed. */
async function passwordSignIn(email: string, password: string): Promise<{ uid: string } | "bad" | "throttled"> {
  // Runtime variable (NEXT_PUBLIC_* values are inlined at build time, which would bake the key into the image).
  const key = process.env.FIREBASE_WEB_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "demo-key";
  const emu = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const base = emu ? `http://${emu}/identitytoolkit.googleapis.com` : "https://identitytoolkit.googleapis.com";
  const r = await fetch(`${base}/v1/accounts:signInWithPassword?key=${encodeURIComponent(key)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const j = (await r.json().catch(() => ({}))) as { idToken?: string; error?: { message?: string } };
  if (r.ok && j.idToken) {
    const decoded = await adminAuth().verifyIdToken(j.idToken);
    return { uid: decoded.uid };
  }
  if (j.error?.message?.startsWith("TOO_MANY_ATTEMPTS")) return "throttled";
  // Operator-side misconfiguration (bad/restricted web API key, wrong project, quota) must not hide
  // behind the generic 401. Log the Google error code (never the email/password) server-side only.
  const code = j.error?.message ?? `HTTP_${r.status}`;
  if (!/^(INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_LOGIN_CREDENTIALS|USER_DISABLED|INVALID_EMAIL|MISSING_PASSWORD)/.test(code)) {
    console.error(`[auth/login] identity provider rejected the request: ${code}`);
  }
  return "bad"; // unknown email, wrong password, disabled user: indistinguishable on purpose
}

export const POST = handle(async (req: Request) => {
  const { email, password } = await parseBody(req, body);
  const ip = clientIp(req);
  const attempt = await reserveLoginAttempt(email, ip);
  if (!attempt.allowed) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(attempt.retryAfterSec) } });
  }
  const r = await passwordSignIn(email, password);
  if (attempt.lockedNow && r === "bad") {
    await audit({ uid: "anonymous", name: "anonymous", role: "NONE" }, "auth.lockout", "auth", "rate-limit", "Sign-in rate limit reached", { ip }).catch(() => {});
  }
  if (r === "throttled") return NextResponse.json({ error: "Too many sign-in attempts. Try again later." }, { status: 429, headers: { "Retry-After": "60" } });
  if (r === "bad") throw new ApiError(401, GENERIC);
  const res = await establishSession(r.uid, req); // a deactivated or profile-less account (valid password) gets 403 here
  await attempt.reset();
  return res;
});
