# Implementation report — collections, field operations, case management, loan extension

Date: 2026-12-14 (updated after the notebook review). Nothing is committed or deployed. Everything was tested on the Firebase emulators only; the real project and the Vercel site are unchanged.

## 1. Audit result
See [GAP_ANALYSIS.md](GAP_ANALYSIS.md). Key finding: the brief assumes Prisma/SQL, a loan entity and a payment-verification workflow; the application uses Firestore, had no loan entity, and posted payments instantly. Decisions taken with the product owner: flat-rate interest, admin verification of payments, case status held on the inquiry record, case status RELOAN (new loan to the same customer, not relocation), and a bank-accounts + cheques module, everything delivered in one pass.

## 2. Existing functionality reused
Session/RBAC and the permission catalog, inquiry/customer/document services, EMI records, the immutable payment ledger and duplicate-transaction guard, private storage and upload validation, audit log, paging helpers, notifications and cron, settings, the UI component library and table patterns.

## 3. Implemented
| Area | Result |
|---|---|
| Collection statuses | PAID, OVERDUE, NEW_PTP, PART_PAID derived from EMI, verified payments and PTP; cannot be set by hand |
| Part payment | multiple partials per EMI; dialog shows due, previously paid, pending, remaining; proof upload |
| Payment verification | PENDING_VERIFICATION, VERIFIED, REJECTED, REVERSED; transactions; maker-checker; history kept |
| Promise to Pay | create, follow up, cancel, supersede, KEPT on full verified payment, MISSED detection and notification |
| Loan information page | dynamic full schedule, principal/interest, paid/outstanding, payment history, summary, old schedule versions |
| Field visits | assignment, recording, Home/Office, up to 5 private photos, consent-based GPS with manual fallback, history |
| Calls | append-only log, configurable status and feedback, follow-ups, history on inquiry |
| Case management | FRESH/ACTIVE/RELOAN/PART_CLOSED/CLOSED, validated transitions, history, filters |
| Inquiry form | PAN, office address, residence type removed from the form (moved to a KYC card); loan requirement and monthly salary added |
| Rejection | configurable reasons, history, reopen by admin only, no silent approval |
| Loan extension | full workflow DRAFT to IMPLEMENTED, revised schedule, history, nothing automatic |
| Notebook review items | Case status = FRESH, ACTIVE, RELOAN, PART_CLOSED, CLOSED, always shown with the agent's name and filterable by agent; Rejected is a visible status; payment dialog has Full payment / Part paid; Savings and Salary account details with cheque records (account numbers masked) |

## 4. Database changes
Additive only: eight new collections and optional fields on existing ones. Details in [DATABASE.md](DATABASE.md). No Prisma schema exists, so `prisma validate` does not apply. No composite index added.

## 5. API and pages
About 40 new endpoints ([API.md](API.md)). New pages: `/loans`, `/loans/[id]`, `/promises`, `/calls`, `/field-visits`; new cards on the inquiry page (rejection, case, loan, PTP, calls, visits); new tabs in Collection Management (payment verification).

## 6. Test results (emulators)
- `tsc --noEmit`: pass. `eslint .`: 0 errors, 0 warnings.
- Vitest: **448/448** across 21 files (was 216 before this work). New suites: payments, PTP, collection status, loans, extensions, loan-calc, visits, calls, cases, inquiry v2, bank accounts and cheques.
- Playwright: **30/30**: the 29 existing specs (updated for payment verification, Part paid and the new inquiry form) plus a new browser spec that creates a loan, checks the full 6-row schedule, changes a case status through the dialog, and opens every new page with zero CSP violations. The CSP spec also covers the new pages.
- The demo seed script was run twice against the emulators: all new modules populated with no warnings, and the second run did not duplicate history.
- Integration found and fixed: loan-number counter bug (NaN), payment-proof storage paths in list responses, brittle tests, and a suite port clash (the suite now runs on port 3100 over 127.0.0.1, because another local app was listening on port 3000).
- Not covered: GPS and camera need a real device; nothing was run against the live Vercel site or the real Firebase project; no Playwright spec yet for the bank card, visits, calls or PTP pages (API-level tests cover them).

## 7. Outstanding business decisions
1. **Extension pricing**: fees, interest on the outstanding balance and foreclosure rules are undefined. The system uses only the approver's EMI and tenure and shows a flat-rate reference.
2. **Extension due dates**: new installments continue the original monthly cadence from the earliest unpaid due date, so overdue rows stay overdue. Confirm.
3. **Partly paid installments** are replaced and the revised schedule covers the remaining balance. Confirm.
4. **Payment verification** applies to admin-entered payments too (admin may verify their own, audited). Confirm if a second person is required.
5. **Part-closed amounts** are recorded and approved but do not change loan balances automatically.

## 8. Known limitations
- Existing agents keep their saved permissions; the admin must tick the new permissions for them (new agents get the defaults).
- Call history is stored against the agent at the time of the call.
- The inquiry page's EMI list still shows the legacy status labels.
- Aadhaar verification remains a tracked status, and mails are recorded, not emailed.
- On Vercel, uploads above 4.5 MB fail.
- Bank/cheque and the other new cards are visible to an agent only after the admin ticks the matching permissions (bank.view/manage, calls, visits, ptp, loans, cases).
- Deploying requires nothing else for the database, but `real:cleanup` now also lists the new collections.
