# Development status

Last updated: 2026-12-10

## Source of requirements
The four handwritten photographs. Item-by-item mapping to features and tests, with emulator and real-Firebase results, is in `TEST_REPORT.md`.

## Phase status
| # | Phase | Status |
|---|-------|--------|
| 1 | Architecture | Done |
| 2 | Firebase config (client, admin, rules, indexes, emulators, `.env.example`) | Done |
| 3 | Authentication (Firebase Auth → server session cookie) | Done, tested |
| 4 | Admin/Agent permissions (UI + page + API + record scope) | Done, tested |
| 5 | Responsive dashboard, header, sidebar, charts | Done, tested |
| 6 | Inquiry management (CRUD, assign, search/filter, history, detail page) | Done, tested |
| 7 | Document management (13-item checklist, upload/view/download/verify/reject/re-upload) | Done, tested |
| 8 | Application status (+history, permissions incl. approve) | Done, tested |
| 9 | Collection management (EMI, reminders, overdue, collection entry, fee updates, defaulters by PAN) | Done, tested |
| 10 | Daily Sales / Daily Collections + CSV export | Done, tested |
| 11 | Notifications (in-app, idempotent generation, cron endpoint) | Done, tested |
| 12 | Reporting & audit logs | Done (audit log written for all mutations; **no audit-log viewer screen**) |
| 13 | Testing | See below |
| 14 | Fixes | Bugs found by tests were fixed (e.g. invalid dates like 2026-02-30 were accepted) |
| 15 | Deployment prep | Docs + config written; **not deployed** |

## Test evidence (last run: `npm run test:ci`, clean emulators)
* `tsc --noEmit`: clean. `eslint .`: clean. `next build`: succeeds.
* Vitest: 65 tests pass — 27 unit (money, dates, overdue calc, PAN masking, CSV, permissions, checklist, validators),
  36 API integration (auth, permissions, inquiry lifecycle, documents, status, EMI/collections, defaulters, reports, notifications, settings),
  2 security-rules checks.
* Playwright (Chromium): 12 tests pass — admin/agent login, permission editing end-to-end, forbidden redirects, the full
  inquiry→document→status→EMI→collection→defaulter flow, no horizontal overflow on 15 pages at 360/390/430/768/1024/1280/1440 px, mobile drawer and dialog fit.

## Known limitations / not verified
* Everything was tested against the **Firebase emulators only**. Not run against a real Firebase project. The emulator does not enforce
  composite indexes; `firestore.indexes.json` was written by hand from the queries and should be verified on a real project.
* Search is prefix-based on name words / email / phone / inquiry ID (indexed keys), capped at 500 matches; it is not full-text.
* Defaulters and reports read up to 2,000–5,000 records into memory per request. Fine for a small/medium book; move to aggregation or
  pre-computed counters for larger volumes.
* Scheduled reminders need an external scheduler hitting `/api/cron/notifications`; otherwise they are generated when users open the app.
* Only Chromium was used for Playwright. No visual-regression, accessibility audit, or load testing was done.
* Aadhaar: tracking only. No payment gateway. No interest/underwriting/repayment-schedule logic (not requested).
* No audit-log viewer UI, no password-reset-by-email flow for agents (admin can reset passwords), no 2FA.
