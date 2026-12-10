import { NextResponse, type NextRequest } from "next/server";

/** Content Security Policy for pages. The app is self-contained (all data goes through same-origin API routes; the
 *  Firebase client SDK is not used in the browser), so every fetch/connect source is 'self'.
 *  Scripts: per-request nonce + 'strict-dynamic' (Next.js applies the nonce to its own scripts during dynamic rendering).
 *  Styles: 'self' + 'unsafe-inline' (see below); no remote origins anywhere. */
export function buildCsp(nonce: string, dev = process.env.NODE_ENV === "development") {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Styles: 'unsafe-inline' is a deliberate, scoped compromise. Radix Dialog (react-remove-scroll) injects an un-nonced
    // <style> element when a modal opens, and Recharts/Radix use style attributes. Scripts stay strictly nonce-based, and
    // CSS injection cannot execute code. (A nonce in style-src would make browsers ignore 'unsafe-inline'.)
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Optimistic gate: unauthenticated page requests go to /login. Real verification happens server-side
 *  in the (app) layout and in every API route — never rely on this alone. Also issues the CSP nonce. */
export function proxy(req: NextRequest) {
  const has = req.cookies.get("__crm_session")?.value;
  const { pathname } = req.nextUrl;
  if (!has && pathname !== "/login") {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};
