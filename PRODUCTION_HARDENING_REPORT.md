# Production Hardening Report

Scope: close the issues listed in `QA_REPORT.md`. No new business modules, no redesign. Nothing was deployed or committed.
Statuses: PASS = executed and passed. NOT TESTED = not executed. Destructive and security tests ran on the **Firebase Emulator Suite only**.

## Summary

| Task | Result |
|---|---|
| 1. Server-side session revocation | Done, PASS |
| 2. Distributed login rate limiting | Done, PASS |
| 3. Content Security Policy | Done, PASS (one scoped compromise on styles, see 3) |
| 4. Result limits and pagination metadata | Done, PASS |
| 5. Audit-log retention | Done, PASS (never run against the real project) |
| 6. Cloud Run configuration | Done; standalone server PASS, Docker image build NOT TESTED (Docker daemon not running here) |
| 7. Regression tests | 216 Vitest + 29 Playwright PASS on emulators |

Final gates (all run after the last code change): `tsc --noEmit` 0 errors, `eslint .` 0 errors and 0 warnings, `npm audit --omit=dev` 0 vulnerabilities, `next build` OK, `npm run test:ci` exit 0.

| Suite (emulators) | Tests | Result |
|---|---|---|
| Unit (`tests/unit`: lib 30, hardening 14) | 44 | PASS |
| API flow | 36 | PASS |
| API notebook | 25 | PASS |
| API rules (Firestore/Storage, incl. signed-in admin token) | 4 | PASS |
| API audit (QA suite, now 65 incl. password reset and permission checks) | 65 | PASS |
| API hardening (new) | 42 | PASS |
| Playwright (17 earlier + csp 3 + hardening 5 + audit 4) | 29 | PASS |
| **Total** | **245** | **0 failed** |

Real project `loancrm-d5eb0` (non-destructive only): login via the new endpoint, `/api/auth/me`, all 8 changed list endpoints (HTTP 200), logout, replay of the old cookie (401), wrong password (401 generic), CSP header, Playwright `csp.spec.ts` (3/3 PASS, all 13 app pages with zero violations), audit-retention **dry run** (0 scanned, nothing deleted). The destructive suites (`hardening.test.ts`, rate-limit, retention) refuse to run against the real project (they throw if `REAL_FIREBASE_API_KEY` is set).

---

## 1. Server-side session revocation

**Files:** `src/lib/auth/session.ts` (rewritten), `src/lib/auth/login.ts` (new), `src/app/api/auth/{login,session,logout}/route.ts`, `src/app/api/agents/[uid]/sessions/route.ts` (new), `src/lib/services/users.ts`, `src/lib/types.ts`, `src/app/(app)/agents/agent-manager.tsx`, `scripts/test-data.ts`.

**Implementation**
- The Firebase session cookie is replaced by a random 256-bit opaque token. Firestore `sessions/{sha256(token)}` stores `uid`, `createdAtMs`, `expiresAtMs`, `revokedAt`, IP and user agent. Only the hash is stored, so a database read never yields a usable cookie.
- Every protected API and page goes through `getSessionUser()`: it reads the session document and the user document in parallel (2 reads, cached per request) and rejects when the session is missing, revoked, expired, the user is inactive, or the session was created before the user's `sessionsValidFromMs`. The previous design also made a network call to Firebase Auth on every request (`checkRevoked`); that call is gone.
- Logout revokes the current session only (other devices stay signed in) and clears the cookie with the same attributes. It is idempotent.
- Password reset and deactivation set `sessionsValidFromMs` in the same write as the change (one write kills all sessions) and also revoke Firebase refresh tokens.
- Admin "Sign out everywhere": `DELETE /api/agents/{uid}/sessions` plus a button on the Agent Management page. Admin-only, agents only.
- Cookie: `HttpOnly`, `Secure` (production), `SameSite=Lax`, 5 days, `Path=/`.
- Audit events added: `auth.login`, `auth.logout`, `auth.sessions_revoked`.

**Tests (all PASS):** cookie flags and opaque format; only a hash is stored; logout makes a copied cookie fail immediately (API and browser); logout is idempotent; logging out one device leaves another session valid; expired session rejected; admin revoke kills all sessions of that agent only; only admins can revoke, not themselves, not unknown users; password reset and deactivation revoke sessions and write audit entries; forged and unknown tokens rejected; `sessions`/`rateLimits` unreachable from the browser. Anonymous access to every API route still returns 401.

**Remaining limitations**
- Each request costs 2 Firestore reads (previously 1 read plus an Auth call). A short in-memory cache would save reads but would delay revocation, so it was not added.
- `expiresAt` needs a Firestore TTL policy to purge old documents (command in `DEPLOYMENT.md`). Expiry is enforced by the app regardless.
- Sessions last 5 days absolute; there is no idle timeout.

## 2. Login rate limiting

**Files:** `src/lib/auth/rate-limit.ts` (new), `src/app/api/auth/login/route.ts` (new), `src/app/login/login-form.tsx`, `.env.example`, `.env.emulator`.

**Implementation**
- The browser used to sign in directly against Firebase, so the server never saw failed attempts. Sign-in now posts to `POST /api/auth/login`; the server calls the Identity Toolkit REST endpoint (emulator-aware) and opens a session. The Firebase client SDK was removed from the browser (`src/lib/firebase/client.ts` deleted).
- Counters live in Firestore `rateLimits/{sha256(key)}` and are updated in transactions, so all Cloud Run instances share them. An attempt is counted before the password is checked, so parallel guesses cannot slip past. Success clears the email+IP counter and gives the attempt back on the shared counters.
- Three keys, fixed 15-minute window (`LOGIN_WINDOW_SECONDS`): email+IP **5**, IP **30**, email **15**. A lock ends by itself at the end of the window (no permanent lock-out). An attacker on another network cannot lock out the real user, because the strict limit is per email+IP.
- Over the limit: HTTP 429 with `Retry-After`. Unknown accounts, wrong passwords and disabled accounts all return the same 401 `Invalid email or password`, and the same limits apply to unknown emails, so responses do not reveal whether an account exists. The login form shows a "try again in N minutes" message.
- Client IP comes from the `X-Forwarded-For` entry added by the platform (`TRUSTED_PROXY_HOPS`, default 1), not from the spoofable leading value. One `auth.lockout` audit entry is written when a limit is first reached, not one per blocked request.

**Tests (all PASS):** 5 failures then 429 with Retry-After, correct password also refused while locked; unknown and known emails behave identically (status sequence and bodies); lock expires after the window; attacker IP cannot lock out the user's own IP; other accounts on the same IP unaffected; success resets the count; email case-insensitive; counters stored in Firestore as hashes only (no email or IP in the data); malformed bodies do not consume attempts; GET is 405; unit tests for IP parsing and configuration; browser test for the 429 message and recovery.

**Remaining limitations**
- Someone can still guess passwords directly against Google's public sign-in endpoint with the (public) Web API key, bypassing this server. Firebase applies its own throttling there. Closing it fully would need Identity Platform with reCAPTCHA or blocking functions, which is a separate product decision.
- Behind an external HTTPS load balancer set `TRUSTED_PROXY_HOPS=2`; a wrong value weakens the per-IP limit.

## 3. Content Security Policy

**Files:** `src/proxy.ts`, `src/lib/zod-config.ts` (new), `src/app/forbidden/page.tsx`, imports of `zod-config` in client forms and validators.

**Implementation** (header sent on every page response, fresh nonce per request, applied by Next.js to its own scripts):
```
default-src 'self'; script-src 'self' 'nonce-<random>' 'strict-dynamic'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```
- Inspection showed the app is self-contained: all data goes through same-origin API routes, and after Task 2 the browser no longer contacts Firebase, so there are **no remote origins and no wildcards**. `unsafe-eval` is used in development only.
- Opening every page under the policy found a real violation: Zod 4 probes `new Function("")` to JIT-compile parsers. Zod falls back safely, but the browser reports it. Fixed by `z.config({ jitless: true })` (`src/lib/zod-config.ts`), loaded before any schema.
- **Scoped compromise:** `style-src` allows `'unsafe-inline'`. Radix Dialog (react-remove-scroll) injects an un-nonced `<style>` element when a modal opens, and Radix/Recharts use style attributes. Adding a style nonce makes browsers ignore `unsafe-inline` and breaks every modal (this failed in testing). Script execution is unaffected: `script-src` stays strictly nonce-based. Static `/forbidden` was made dynamic so it receives a nonce.

**Tests (all PASS, also on the real project):** header shape (nonce, `strict-dynamic`, no `unsafe-eval`, no wildcard, required directives, nonce differs per request); login plus 13 app pages plus a modal load with **zero** CSP violations in Chromium (violations collected from `securitypolicyviolation` events and console); the policy blocks an injected inline event handler, a foreign `fetch`, a foreign image and a foreign iframe; unit tests of the policy builder.

**Remaining limitations**
- `style-src 'unsafe-inline'` as explained above.
- API responses carry no CSP (they are JSON or user files; the file route is intentionally excluded so the browser PDF viewer works). They keep `X-Content-Type-Options: nosniff`.
- The 404 page is statically generated and has no nonce, so its scripts are blocked; the page still renders as static HTML.
- Browser developer tools were not driven by hand; verification used Playwright and Chromium's CSP violation events.

## 4. Result limits

**Files:** `src/lib/services/paging.ts` (new), `src/components/crm/list-notice.tsx` (new), services `applications, documents, mails, collections, reports, dashboard, inquiries, notifications`, API routes `applications, documents/queue, mail/[kind], defaulters, fee-updates, daily-sales(+export), daily-collections(+export)`, UI `application-list, documents/queue, mail-queue, collection-manager, sales-view, collections-view, inquiry-list`.

**Implementation**
- `scanAll()` reads a query to the end in 1000-document chunks up to `SCAN_MAX = 5000`. If more exist it returns `incomplete: true`; it never silently truncates.
- Every previously capped list now returns `{ items, meta: { returned, matched, limit, offset, hasMore, incomplete } }` and accepts `limit` (1 to 1000) and `offset`. The UI shows "Showing N of M", a **Show more** button, and an amber alert when results are incomplete (`ListNotice`).
- Reports: totals and charts are computed over **all** scanned rows, independent of page size; only the row list is paged. CSV export includes every scanned row, and when incomplete it adds an `INCOMPLETE EXPORT` row and an `X-Export-Incomplete` header.
- Bugs removed along the way: applications used to take the first 500 documents by id and only then sort by date, so "latest" could be wrong; Daily Sales silently showed only the first 100 rows; inquiry search showed only the first 20 matches with no way to continue (now offset cursors `o:N`); "Mark all notifications read" touched only 200; the dashboard 30-day chart read only 500 inquiries.

**Tests (all PASS):** unit tests of `scanAll` (chunking, cap, exact cap, empty) and `pageOf`; API tests that walk every list page by page and assert every record appears exactly once and `matched` equals the walked count (applications, document queue, mail queue, defaulters, fee updates); daily sales and collections totals stay correct with page size 1; export row count equals the report count; search paging reaches all matches; out-of-range `limit`/`offset` return 400 on all 7 endpoints; mark-all-read; browser tests that partial and incomplete results show the notice and that Show more requests a bigger page (mocked API responses).

**Remaining limitations**
- The 5000-document scan cap still exists (now visible, never silent). It was **not** reproduced with real 5000-row data; the cap logic is covered by unit tests with a fake query and the UI notice by mocked responses.
- Lists are offset-paged from a full scan, so each page request re-reads up to the scan size. Fine at current volumes; move to indexed cursor paging when lists regularly exceed a few thousand rows.
- The document queue for agents scans all documents and filters by ownership in memory (the document records carry no agent field), so an agent's view can hit the cap earlier than their own volume suggests.

## 5. Audit-log retention

**Files:** `src/lib/services/audit-retention.ts` (new), `scripts/audit-retention.ts` (new), `src/app/api/cron/audit-retention/route.ts` (new), `package.json` (`audit:retention`, `audit:retention:emulator`), `DEPLOYMENT.md`.

**Implementation**
- Ordinary records: kept `AUDIT_RETENTION_DAYS` (default 730, floor 90). Protected records (`auth.*`, `agent.*`, `settings.*`, `collection.*`, `emi.*`, `payment.*`, `feeUpdate.*`, `application.status`, `document.access`, `audit.*`): kept `AUDIT_RETENTION_PROTECTED_DAYS` (default 2555, about 7 years, floor 365, never below the ordinary period). Configuration cannot go below the floors.
- Financial records themselves (`collections`, `paymentRecords`, `emiRecords`) are never touched.
- The sweep is a **dry run unless executed explicitly**. It walks old records in batches with a snapshot cursor, deletes in batches of 400, is idempotent, and writes one `audit.retention` record (itself protected).
- CLI: `npm run audit:retention` (report only). Deleting needs `--execute --confirm-project=<project-id>`; against a real project it additionally needs `ALLOW_PRODUCTION_AUDIT_CLEANUP=yes`. The cron route `/api/cron/audit-retention` needs the Bearer secret and deletes only when `AUDIT_RETENTION_ENABLED=true`.

**Tests (all PASS):** defaults and floors (unit); dry run reports and deletes nothing; execute removes only expired records and keeps recent, mid-age and protected-within-period records; second run deletes nothing (idempotent) and exactly one retention record exists; a configuration of 1 day cannot remove records younger than the floors; custom retention schedules for ordinary vs protected records; payment and collection document counts unchanged; cron route 401 without secret, dry run with it; CLI refuses without `--confirm-project`, with the wrong project, and a plain run is a dry run. Against the real project only the **dry run** was executed (0 scanned): no destructive cleanup was run and none will be without your approval.

**Remaining limitations**
- Scheduling is not created (no deployment). The Cloud Scheduler command is in `DEPLOYMENT.md`.
- The policy values (2 years / 7 years) are defaults chosen here; confirm them against your compliance requirements.
- Deletion is permanent. If you need an archive, export audit logs (BigQuery or Storage export) before enabling execution.

## 6. Cloud Run configuration

**Files:** `Dockerfile` (new), `.dockerignore` (new), `next.config.ts` (`output: "standalone"`), `scripts/start-standalone.sh` (new), `scripts/run-suite.sh`, `src/lib/firebase/admin.ts`, `.env.example`, `DEPLOYMENT.md`.

**Implementation**
- Multi-stage Node 22 image, non-root user, listens on `$PORT` (8080), runs `node server.js` from the standalone output. App Router pages and API route handlers are unchanged. No `NEXT_PUBLIC_*` build arguments are needed any more.
- Credentials: the Admin SDK uses Application Default Credentials from the Cloud Run runtime service account (no key file). `FIREBASE_SERVICE_ACCOUNT_JSON` remains optional via Secret Manager. `.dockerignore` excludes `.env*`, `serviceAccount.json` and `.secrets`. The Web API key is read at runtime from `FIREBASE_WEB_API_KEY` (a `NEXT_PUBLIC_*` variable would be inlined at build time).
- Uploads: route handlers have no 1 MB body cap and the proxy matcher excludes `/api`. Cloud Run allows 32 MB bodies, above the 10 MB limit. Vercel's about 4.5 MB limit is why Vercel is no longer recommended.
- The test suite now runs the same standalone `server.js` that the container runs.

**Tests:** the whole Vitest and Playwright suite ran against the standalone server (PASS). Uploading exactly 10 MB succeeds and downloads back; 10 MB + 1 byte returns 400 with a clear message (PASS, emulator).

**NOT TESTED:** `docker build` and running the container (the Docker daemon was not running); Cloud Run deployment, IAM role bindings and Cloud Scheduler jobs (deployment was out of scope); behaviour behind a real Google load balancer (`TRUSTED_PROXY_HOPS`).

## Files modified or added in this phase

Auth and security: `src/lib/auth/{session,login,rate-limit}.ts`, `src/app/api/auth/{login,session,logout}/route.ts`, `src/app/api/agents/[uid]/sessions/route.ts`, `src/proxy.ts`, `src/lib/zod-config.ts`, `src/lib/types.ts`, `src/lib/services/users.ts`, `src/lib/firebase/admin.ts`; removed `src/lib/firebase/client.ts`.
Limits: `src/lib/services/{paging,applications,documents,mails,collections,reports,dashboard,inquiries,notifications}.ts`, API routes for the lists above, UI `src/components/crm/list-notice.tsx` plus the 7 list components, `src/app/(app)/agents/agent-manager.tsx`, `src/app/login/login-form.tsx`, `src/app/forbidden/page.tsx`, client forms (zod-config import).
Retention: `src/lib/services/audit-retention.ts`, `scripts/audit-retention.ts`, `src/app/api/cron/audit-retention/route.ts`.
Deployment: `Dockerfile`, `.dockerignore`, `next.config.ts`, `scripts/{start-standalone.sh,run-suite.sh,test-data.ts}`, `.env.example`, `.env.emulator`, `package.json`, `DEPLOYMENT.md`.
Tests: `tests/unit/hardening.test.ts`, `tests/api/hardening.test.ts`, `tests/api/audit.test.ts` (logout and enumeration updates), `e2e/{csp,hardening}.spec.ts`.
Docs: this report.

## Remaining risks and decisions for you
1. Rotate the service-account key and change the shared passwords (unchanged from `QA_REPORT.md`). `.env.local` now also holds `FIREBASE_WEB_API_KEY` (a public identifier; the file is git-ignored).
2. Run the Firestore TTL commands and create the Cloud Scheduler jobs after deployment.
3. Decide whether audit retention should ever be switched from dry run to deleting, and confirm the periods.
4. Build and run the Docker image once on a machine with Docker before the first deploy.
5. Existing browser sessions created before this change stop working at deployment (the cookie format changed); everyone signs in again once.
6. The "Smoke Test" inquiry INQ-000001 is still in the real database.
