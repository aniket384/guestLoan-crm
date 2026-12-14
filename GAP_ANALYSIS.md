# Gap Analysis — Collections, Field Ops, Case Management, Loan Extension

Audit of the existing repository against the enhancement brief. No application code has been changed yet.

## 1. Architecture facts that differ from the brief

| Brief assumes | Repository reality | Consequence |
|---|---|---|
| Prisma / SQL, migrations, DECIMAL, foreign keys | **Firebase Firestore** (Admin SDK in Next.js route handlers), money stored as integer minor units (`amountMinor`) | No Prisma schema, no `prisma validate`, no SQL migrations. Equivalent: typed collections in `src/lib/types.ts`, composite indexes in `firestore.indexes.json`, rules in `firestore.rules`, Firestore transactions, integer money. All "DB changes" below are Firestore collections. |
| `CLAUDE.md`, `DATABASE.md`, `API.md`, `WORKFLOWS.md`, `CHANGELOG.md` exist | Only `README.md`, `DEPLOYMENT.md`, `QA_REPORT.md`, `TEST_REPORT.md`, `PRODUCTION_HARDENING_REPORT.md`, `DEVELOPMENT_STATUS.md` | The four missing docs will be created. |
| A "Loan" entity with loan account number, tenure, interest | **No loan entity.** The unit is an *inquiry* (`inquiries`), with `emiRecords` linked by `inquiryId`. | See decision D1. |
| A "case" module with a case status | **No case module.** The inquiry status (5 values) is the only lifecycle. | New case status field + history. See D3. |
| Existing manual payment verification (PENDING/VERIFIED/REJECTED/REVERSED) | **Not present.** `recordCollection` applies a payment to the EMI immediately inside a transaction (`status: "Completed"`). There is an immutable ledger and duplicate-transaction guard (`paymentRecords/txn_<hash>`). | See decision D2. |
| React/Prisma tests | Vitest (API, on emulators) + Playwright | Same tooling is reused. |

## 2. Status by area

### Already implemented (reuse)
- EMI records (`emiRecords`): due date, amount, `paidMinor`, `open`; derived display status Paid / Partially Paid / Overdue / Due Today / Upcoming.
- **Partial and multiple payments against one EMI** (balance reduced per payment, overpayment rejected, EMI closes at full payment).
- Duplicate transaction prevention (platform + transaction ID ledger key), Firestore transaction, immutable ledger entry, audit log.
- Payment platforms and modes configurable in Settings; cash needs no transaction ID.
- RBAC: ADMIN/AGENT with per-agent permission catalog (`src/lib/constants.ts`), agent scoped to assigned inquiries.
- Private document storage with signed access, upload type/size/magic-byte checks (reusable for visit photos).
- Audit log, paging helpers, notification service, session revocation, CSP.

### Partially implemented
| Requirement | What exists | Missing |
|---|---|---|
| Collection statuses PAID / OVERDUE / PART_PAID | Derived display status | Names differ (`Partially Paid`); **NEW_PTP** absent; due-today/upcoming extra states |
| Part-paid entry form | Record payment dialog accepts any amount ≤ outstanding | Show previous paid / remaining; payment proof upload; loan account no.; EMI no. context |
| Payment platform/method/transaction ID/remarks | Present | Payment proof file |
| Inquiry form | Customer name, email, phone, address, remarks | Loan requirement amount, monthly salary |
| Inquiry rejection | None (statuses only) | Whole rejection-reason feature |
| Defaulters / overdue views | Present | Link to PTP, call, case status |

### Missing entirely
- Loan record (loan number, loan amount, disbursement date/amount, processing fee, tenure, rate, schedule with principal/interest split).
- Payment verification states (D2).
- Promise to Pay (+ missed-PTP detection).
- Field visits (+ private photos, GPS with consent, manual address).
- Collection call management (+ configurable call status and feedback).
- Case status model (FRESH/ACTIVE/RELOCATION/PART_CLOSED/CLOSED) with history and sub-details. *(Update: RELOCATION was replaced by RELOAN — a new loan to the same customer — after the product owner confirmed the notebook wording.)*
- Rejection history and configurable rejection reasons.
- Loan extension request → approval → revised schedule → history.

### Existing behaviour that must change
- Inquiry create/edit validation and UI: remove PAN, office address, residence type; add loan requirement and monthly salary. **PAN / office address / residence type stay on the customer record and in the document-verification checklist** (the checklist reads `customer.residenceType`, `officeAddress` and the defaulters search reads `pan`). The inquiry form therefore must stop *collecting* them but the data model and KYC screens keep them.
- Rename display of "Partially Paid" to `PART_PAID` semantics without breaking stored data.

## 3. Proposed Firestore collections (new)
`loans`, `loanSchedules` (original + revised, versioned), `promisesToPay`, `fieldVisits`, `collectionCalls`, `caseStatusHistory`, `rejectionHistory`, `loanExtensionRequests`, `loanExtensionHistory`, plus settings lists (`callStatuses`, `callFeedback`, `rejectionReasons`). `collections` and `emiRecords` are extended with optional fields only (no destructive change).

## 4. Breaking-change risks
- Adding payment verification (D2) changes what dashboards and daily collections count; existing records must be back-filled as VERIFIED.
- Removing fields from the inquiry form must not remove them from `customers` or the checklist.
- A revised extension schedule must never rewrite `emiRecords` that already carry payments.
- Firestore rules/indexes must be updated together with new collections; the emulator rules suite must be extended.

## 5. Blocking business decisions
- **D1 — Loan model and calculation.** The brief asks for principal/interest components and a revised schedule, but the application holds no loan terms or interest method. Need: how loans are created (from an Approved inquiry?), interest method (flat vs reducing balance) and rate source, and the extension re-pricing rules. The brief forbids inventing these.
- **D2 — Payment verification.** The brief says "maintain the existing verification workflow", but none exists. Need to confirm adding PENDING_VERIFICATION → VERIFIED/REJECTED/REVERSED (with an admin verifier) and that existing payments are treated as VERIFIED.
- **D3 — Case vs inquiry.** Is a "case" the same record as the inquiry/loan (status added to it), or a separate record created after disbursement?
