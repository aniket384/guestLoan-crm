# QA & Production Readiness Report

Statuses: PASS = executed and passed. FAIL = executed and failed. NOT TESTED = not executed. BLOCKED = cannot be executed or needs an owner action.
Environments: **EMU** = Firebase Emulator Suite (destructive and security tests). **REAL** = real project `loancrm-d5eb0`; only data created by the tests was deleted afterwards (`npm run real:cleanup`).

## 1. Project overview
Next.js 16 App Router + TypeScript + Tailwind 4. Firebase Auth (client sign-in only), Firestore and Storage accessed only through the Admin SDK in API route handlers. Session = httpOnly cookie; role, active flag and permissions are re-read from Firestore on every request. Firestore and Storage rules deny all direct client access. Money is stored in integer paise.
Inspection found no TODO/FIXME markers, no mock data, no placeholder functions in `src` or `scripts`. Every button exercised by the end-to-end specs performs its real action.

## 2. Modules inspected
Dashboard, Inquiry, Customer information, Document Verification, Application Status, Sanction Mail, Disbursement Mail, Daily Sales, Daily Collections, EMI records, EMI reminders, Overdue, Defaulters, Payment records, Notifications, Fee updates, Agent Management, Settings. "Reports" exist only as Daily Sales / Daily Collections with CSV export (no separate reports module).

## 3. Authentication results
| Test | EMU | REAL |
|---|---|---|
| Admin login | PASS | PASS |
| Agent login | PASS | PASS |
| Invalid credentials (UI error, API 401) | PASS | PASS |
| Logout clears cookie; protected page redirects after logout; back button shows no data | PASS | PASS |
| Tampered / garbage cookie rejected | PASS | PASS |
| Inactive agent: session dies, login refused, reactivation works after re-login | PASS | NOT TESTED (added after the last real run) |
| Password reset by admin: old password rejected, old session revoked, new works, weak password refused | PASS | NOT TESTED (added after the last real run) |
| Direct access to protected pages and APIs | PASS | PASS |
| Session expiry by elapsed time (5 days) | NOT TESTED (cannot wait; revocation checks are tested instead) | NOT TESTED |
| Self-service "forgot password" email flow | NOT TESTED — not implemented; reset is admin-only | NOT TESTED |
| Role/permission manipulation via browser requests (role, permissions, active in bodies; PATCH own record) | PASS | NOT TESTED (added after the last real run) |

## 4. Permission test results
- Admin full access: PASS (EMU, REAL).
- Agent nav shows only permitted items; restricted pages redirect to `/forbidden`: PASS (EMU, REAL).
- Restricted APIs return 401 (anonymous) or 403 (missing permission): PASS. Anonymous calls to every API route on GET/POST/PATCH/PUT/DELETE: PASS (route list is read from the filesystem).
- Agents cannot change their own permissions: PASS.
- Admin enables/disables permissions; the next request on the same session reflects it: PASS (EMU only).
- Wildcard or unknown permission strings grant nothing: PASS (EMU only).
- Agent cannot read, edit, status-change, annotate, archive, assign, upload to, download from, or pay against another agent's records, even with broad permissions: PASS (EMU, REAL).
- PAN masked without `collections.view_full_pan`, in every list and detail response: PASS.

## 5. API test results
EMU: unit 30, flow 36, notebook 25, rules 4, audit 62 = **157 PASS, 0 FAIL**. REAL (run before the last 7 password/permission tests were added): 150 PASS, 0 FAIL.

## 6. Firebase test results
| Check | EMU | REAL |
|---|---|---|
| Firestore reads/writes via Admin SDK | PASS | PASS |
| Auth connectivity | PASS | PASS |
| Storage upload/download via API | PASS | PASS |
| Firestore rules: anonymous and signed-in ADMIN token denied | PASS | PASS |
| Storage rules: anonymous and signed-in ADMIN token denied | PASS | PASS |
| Indexes (15) | not enforced by emulator | PASS (all built; list endpoints verified) |
| Admin SDK server-side authorization (every route re-checks the session user) | PASS | PASS |

## 7. Document security results
Private files only; no public or signed URLs; streamed by an authorized API with `no-store` and `nosniff`; view and download are separate permissions; other agents are refused; HTML or SVG disguised as PDF/PNG is rejected by magic-byte check; path-traversal file names are sanitized; size and count limits enforced; every access audit-logged. All PASS on EMU; the first four also PASS on REAL.

## 8. Financial calculation results
Paise precision (`5000.50` → 500050): PASS. Overdue days: PASS. Zero, negative, non-numeric, over-precise amounts rejected: PASS. Future and impossible dates rejected: PASS. Partial then full payment, outstanding amount: PASS. Duplicate transaction ID rejected; 5 concurrent duplicates yield exactly one success: PASS. Concurrent payments never exceed the EMI amount and the ledger sum equals paid: PASS. Paid EMI cannot be edited or deleted; no edit/delete endpoint for payments; audit entries recorded: PASS. Defaulter list by PAN: PASS. All on EMU; main flow also on REAL (concurrency tests not run on REAL).

## 9. Responsive testing results
Chromium only, EMU: 15 pages + inquiry detail at 360, 390, 430, 768, 1024, 1280, 1440 px (no horizontal overflow, controls reachable) and the mobile drawer: PASS. Login, header, sidebar, cards, charts, tables (stacked cards on small screens), forms, modals and notifications are covered by that spec. REAL: NOT TESTED. Firefox and Safari: NOT TESTED.

## 10. TypeScript
`npx tsc --noEmit`: PASS, 0 errors.

## 11. ESLint
`npx eslint .`: PASS, 0 errors and 0 warnings (one unused-variable warning was found and removed).

## 12. Unit tests
`tests/unit`: 30 PASS.

## 13. Integration (API) tests
`tests/api`: 127 PASS on EMU (flow, notebook, rules, audit). REAL: 120 PASS before the last additions.

## 14. Playwright
EMU: 21 PASS, 0 FAIL. REAL: 13 PASS (access, notebook, workflow, audit specs; responsive spec not run on REAL).

## 15. Production build
`npx next build`: PASS (also re-run after the final changes).

## 16. Bugs discovered
1. Malformed pagination cursor returned HTTP 500.
2. Upload type trusted the client-declared MIME type.
3. `/api/documents/file` and `/api/mail/*` validated input before authenticating.
4. Earlier phase: impossible dates accepted; partial customer patch wiped fields; transaction read-after-write in inquiry update; lint rule violations.

## 17. Bugs fixed
All of section 16. Each fix has a regression test.

## 18. Remaining issues
- Fixed result caps with no truncation notice: applications 500, document queue 400, mail queue 500, defaulters 2000, daily reports 5000, fee updates 200.
- Logout does not revoke the session server-side (stolen cookie valid up to 5 days unless user is deactivated or password reset).
- No forgot-password email flow for agents.
- No app-level login rate limit (Firebase throttles); no Content-Security-Policy header.
- Firestore is in the US region (`nam5`); latency about 1 s per request from India.
- Sanction/Disbursement mail is record-only (no SMTP).
- Audit logs grow without a retention policy. No load or performance test was run.
- Test inquiry INQ-000001 "Smoke Test" remains in the real database.

## 19. Security vulnerabilities
No exploitable vulnerability found in code. `npm audit --omit=dev`: 0 vulnerabilities. Open exposure: the service-account private key and the admin/agent passwords were shared in chat (BLOCKED until you rotate them).

## 20. Production blockers
1. BLOCKED, owner action: rotate the service-account key; change admin and agent passwords.
2. BLOCKED if hosting on Vercel: 10 MB uploads exceed the ~4.5 MB request-body limit; use Cloud Run or lower the upload limit.
3. Delete test inquiry INQ-000001 from the real database.
4. Re-run the new password/permission tests against REAL (see section 3) after deployment configuration.

## Totals
| | Count |
|---|---|
| Automated tests PASS (EMU: 157 Vitest + 21 Playwright) | 178 |
| Automated tests FAIL | 0 |
| REAL runs (last full real run, before the final 7 tests) | 150 Vitest + 13 Playwright PASS, 0 FAIL |
| NOT TESTED items | 8 (session time expiry, forgot-password flow, REAL run of the 7 newest tests, REAL responsive, Firefox/Safari, load testing, REAL concurrency tests, email sending) |

Secrets check: grep of the repository (excluding `node_modules`, `.next`, `.git`, `.env.local`, `serviceAccount.json`) found no private key, API key or password. `.env.local`, `serviceAccount.json` and `*-debug.log` are git-ignored. Nothing has been committed.
