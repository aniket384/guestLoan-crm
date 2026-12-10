import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/firebase/admin";

/**
 * Distributed login throttle. Counters live in Firestore (`rateLimits`), so every Cloud Run instance
 * shares them. Attempts are counted BEFORE the password is checked (inside a transaction), so parallel
 * guesses cannot slip past the limit. A successful login gives the attempt back.
 *
 * Three independent keys; none depends on whether the account exists, so responses reveal nothing:
 *  - email+ip : strict, so one attacker cannot lock a real user out from other networks
 *  - ip       : many accounts from one address
 *  - email    : distributed guessing against one account (higher limit)
 * Fixed window; a lock ends by itself when the window ends. There is no permanent lock-out.
 */
const num = (v: string | undefined, d: number) => (v && Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : d);
export const limits = () => ({
  windowMs: num(process.env.LOGIN_WINDOW_SECONDS, 15 * 60) * 1000,
  pair: num(process.env.LOGIN_MAX_PER_EMAIL_IP, 5),
  ip: num(process.env.LOGIN_MAX_PER_IP, 30),
  email: num(process.env.LOGIN_MAX_PER_EMAIL, 15),
});

const COLLECTION = "rateLimits";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** Client address as seen by the platform. Cloud Run appends the real client IP to X-Forwarded-For. */
export function clientIp(req: Request): string {
  const hops = num(process.env.TRUSTED_PROXY_HOPS, 1);
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return parts[parts.length - hops] ?? "unknown";
}

type Entry = { count: number; windowStart: number };

export type Attempt = { allowed: true; lockedNow: boolean; release: () => Promise<void>; reset: () => Promise<void> } | { allowed: false; retryAfterSec: number };

/** Reserve one login attempt. Returns allowed:false (with Retry-After) when any key is over its limit. */
export async function reserveLoginAttempt(email: string, ip: string): Promise<Attempt> {
  const L = limits();
  const e = email.trim().toLowerCase();
  const keys = [
    { id: hash(`pair|${e}|${ip}`), max: L.pair },
    { id: hash(`ip|${ip}`), max: L.ip },
    { id: hash(`email|${e}`), max: L.email },
  ];
  const refs = keys.map((k) => db().collection(COLLECTION).doc(k.id));
  const now = Date.now();
  let lockedNow = false;
  const blocked = await db().runTransaction(async (tx) => {
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    let retry = 0;
    const next = snaps.map((s, i) => {
      const cur = s.exists ? (s.data() as Entry) : null;
      const fresh = !cur || now - cur.windowStart >= L.windowMs;
      const entry: Entry = fresh ? { count: 0, windowStart: now } : cur;
      if (entry.count >= keys[i].max) retry = Math.max(retry, Math.ceil((entry.windowStart + L.windowMs - now) / 1000));
      return entry;
    });
    if (retry > 0) return retry; // over the limit: do not extend the window, so the lock always expires on time
    lockedNow = next.some((entry, i) => entry.count + 1 === keys[i].max);
    next.forEach((entry, i) => tx.set(refs[i], { count: entry.count + 1, windowStart: entry.windowStart, expiresAt: new Date(entry.windowStart + L.windowMs * 2) }));
    return 0;
  });
  if (blocked > 0) return { allowed: false, retryAfterSec: Math.max(1, blocked) };

  const adjust = (which: number[], set: boolean) => async () => {
    await db().runTransaction(async (tx) => {
      const snaps = await Promise.all(which.map((i) => tx.get(refs[i])));
      snaps.forEach((s, j) => {
        if (!s.exists) return;
        const d = s.data() as Entry;
        if (set) tx.delete(refs[which[j]]);
        else tx.update(refs[which[j]], { count: Math.max(0, d.count - 1) });
      });
    });
  };
  return {
    allowed: true,
    lockedNow, // true only for the attempt that fills a counter: used to log one lockout event, not one per blocked request
    // success: forgive this email+ip pair completely and give back the attempt on the shared counters
    reset: async () => { await adjust([0], true)(); await adjust([1, 2], false)(); },
    release: async () => { await adjust([0, 1, 2], false)(); },
  };
}
