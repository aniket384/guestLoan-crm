# Rakshitdhan Micro Finance — Loan CRM

Inquiry, document-verification, application-status and collection CRM built on
Next.js (App Router) + Firebase (Auth, Firestore, Storage). All backend logic lives in
`src/app/api/**/route.ts` and `src/lib/services/*` using the Firebase Admin SDK. There is no separate server.

Business requirements come from the four handwritten notebook pages: Collection (9 items),
the CRM/inquiry page (statuses, fields, navigation) and the document checklist.

## Stack
Next.js 16 · TypeScript · Tailwind CSS 4 · Radix/shadcn-style UI · Lucide · Firebase Auth / Firestore / Storage ·
Firebase Admin · React Hook Form + Zod · TanStack Table · Recharts · Vitest · Playwright.

## Architecture
```
Browser ──(Firebase Auth SDK: sign-in only)──► Firebase Auth
   │ ID token → POST /api/auth/session → httpOnly session cookie (Admin createSessionCookie)
   ▼
Next.js pages (server components) + API routes ──► Firebase Admin SDK ──► Firestore / Storage
```
* The browser never reads or writes Firestore/Storage. Security rules deny all client access; the server is the only data path.
* Every request re-reads the user (role, `active`, permissions) from Firestore. Nothing is trusted from the client.
* Permissions are enforced in four places: sidebar (UX only), page guards (`requirePage`), API routes (`requireApiUser(perm)`), and per-record scope (agents only see inquiries assigned to them).

### Roles and permissions
* `ADMIN`: everything. `AGENT`: only the permissions an admin enables on **Agent Management → Permissions**.
* Catalog (`src/lib/constants.ts`): inquiry (view, create, edit, assign, archive), documents (view, upload, download, verify),
  application (view, edit, approve), disbursement (view, send), sales (view, export), collections (view, manage_emi,
  record_payment, view_full_pan, export, manage_fees).
* Agents can never change their own permissions (admin-only API; admins cannot edit themselves there either).

### Firestore collections
`users`, `roles`, `permissions`, `inquiries` (+`history` subcollection), `customers`, `documents`, `applications` (+`history`),
`emiRecords`, `collections`, `paymentRecords` (immutable ledger), `notifications`, `feeUpdates`, `auditLogs`, `systemSettings`.

Relationships: `inquiries.customerId → customers`, `inquiries.assignedAgentId → users`, `documents.inquiryId`,
`applications/{inquiryId}` (same id as the inquiry), `emiRecords.inquiryId/customerId`, `collections.emiId`.

Design decisions
* **Money** is stored as integer paise (`amountMinor`). Never floats.
* **Dates** are `YYYY-MM-DD` strings in the configured business timezone (default `Asia/Kolkata`); timestamps are ISO strings plus server timestamps on audit logs.
* **Atomicity**: inquiry creation (counter + customer + inquiry + application), status changes, collection recording (EMI balance + collection + ledger + audit) are Firestore transactions.
* **Duplicate payments**: ledger doc id is a hash of `platform + transactionId`; a duplicate fails inside the transaction.
* **Financial records** are never deleted: paid/part-paid EMIs cannot be edited or deleted; inquiries with EMIs cannot be archived; `paymentRecords` has no delete path.
* **PAN** is masked (`ABXXXXX34F`) everywhere unless the user has `collections.view_full_pan`. Defaulter search by PAN needs the complete PAN for restricted users (prevents partial-match leakage).
* **Documents**: files go to Storage via the API (type + 10 MB checks); there are no public or signed URLs — `GET /api/documents/file` authorizes and streams. Every access is audit-logged.
* **Aadhaar** is a document/status item only. No UIDAI integration.
* **Disbursement Mail** (handwritten page 2): lists Approved/Completed applications; compose from a template, open in the email client (mailto) and mark as sent. The server sends no email. The loan sanction mail is not part of the CRM; agents send it separately.
* **Employment proof**: ID card or offer letter — either satisfies the requirement.
* Test evidence: see `TEST_REPORT.md`.

## Local development (Firebase emulators — no cloud project needed)
Requires Node 20+, JDK 21+ (for the emulators) and `firebase-tools`.
```bash
npm install
npm run emulators            # terminal 1: auth 9099, firestore 8080, storage 9199
npm run seed:emulator        # terminal 2: needs SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD in env
npm run dev:emulator         # loads .env.emulator and starts Next on :3000
```
## Against a real Firebase project
1. Copy `.env.example` → `.env.local`, fill the web config and Admin credentials.
2. `npm run seed` creates the roles/permissions catalog, default settings and the first admin (`SEED_ADMIN_*` vars).
3. Deploy rules/indexes: `firebase deploy --only firestore:rules,firestore:indexes,storage`.
See [DEPLOYMENT.md](DEPLOYMENT.md).

## Collections, field operations, cases and loan extension

Additional modules: payment verification and Promise to Pay (`/collections`, `/promises`), loans and extensions (`/loans`), collection calls (`/calls`), field visits (`/field-visits`), case status and rejection (inquiry detail page). See [DATABASE.md](DATABASE.md), [API.md](API.md), [WORKFLOWS.md](WORKFLOWS.md) and [CHANGELOG.md](CHANGELOG.md). Seed demo data on a test deployment with `BASE_URL=https://<host> npm run demo:data` (add `DEMO_FORCE_EXTRAS=1` once to add loans, cases, bank accounts, calls, PTP and visits to already-seeded demo customers).

## Quality gates
```bash
npm run typecheck
npm run lint
npm test            # unit tests (vitest)
npm run test:ci     # starts emulators, builds, seeds, runs unit + API + Playwright
```
`test:ci` needs JDK 21+. Individual suites: `npm run test:api` (server + emulators already running), `npm run test:e2e`.

## Notifications
In-app. Reminders (upcoming / due today / overdue EMIs, fee-update dates) are generated idempotently when a user's
bell loads, and by `GET /api/cron/notifications` (header `Authorization: Bearer $CRON_SECRET`) for scheduled runs.
