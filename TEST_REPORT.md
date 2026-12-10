# Loan CRM — Test Report

Source of truth: the four handwritten notebook pages. Every handwritten item is mapped below to a feature and to automated tests.

## 1. Environments tested

| Environment | What ran | Result |
|---|---|---|
| Firebase emulators (Auth, Firestore, Storage) | `npm run test:ci`: build, seed, Vitest (unit + API + rules), Playwright | Vitest **93/93**, Playwright **17/17** pass |
| Real Firebase project `loancrm-d5eb0` | Vitest unit + API flow + notebook suites against the production build | **91/91** pass |
| Real Firebase project, browser | Playwright: access, notebook, workflow specs (Chromium) | **9/9** pass |
| Real Firebase project, agent account | Login via Firebase Auth + session cookie; permission-scoped API calls | Pass (see section 4) |
| Static gates | `tsc --noEmit`, `eslint src`, `next build` | Clean |

Not run against the real project: the Firestore/Storage rules test (emulator-only by design) and the responsive viewport spec (run on emulator only: 15 pages + inquiry detail at 360/390/430/768/1024/1280/1440 px, plus mobile drawer).

All test data created on the real project was removed afterwards with `npm run real:cleanup`, which deletes only documents, files and Auth users created after a snapshot.

## 2. Traceability: handwritten page → feature → tests

### Page 1 — Collection Management
| # | Notebook item | Feature | Tests |
|---|---|---|---|
| 1 | EMI date | EMI records with due date, linked to customer/inquiry | P1-1/2 |
| 2 | EMI amount | Amount stored in paise, editable until paid | P1-1/2 |
| 3 | EMI reminders | Upcoming / due today / overdue lists; in-app notifications; cron endpoint | P1-3 (x2) |
| 4 | Overdue by date | Days overdue, outstanding, date-range filter | P1-4 |
| 5 | Collection completed + date | Record payment (transactional); paid EMI immutable | P1-5/6/7 |
| 6 | Amount / transaction ID | Duplicate transaction ID rejected; cash needs no ID | P1-5/6/7, P1-7 |
| 7 | Platform | Free-text platform (manual) | P1-5/6/7 |
| 8 | Fee update dates | Configure, notify upcoming, record updated date | P1-8 |
| 9 | Defaulter list by PAN | PAN search (full PAN for restricted users), masked PAN | P1-9 |

### Page 2 — Dashboard, Inquiry, Mails
| Notebook item | Feature | Tests |
|---|---|---|
| Dashboard sections, Daily Sales, Daily Collections | Dashboard, Daily Sales (agent/status wise, CSV), Daily Collections (CSV) | P2-4, P2-5, P2-nav, Daily Collections |
| Customer name, mail, contact, address | Inquiry form and storage | P2-1 |
| Agent who will handle | Assign / reassign agent | P2-2 |
| Five statuses | Inquiry status flow with history | P2-3 |
| Sanction mail | Sanction Mail screen: compose, mailto, mark as sent; Approved/Completed only | P2-mail tests (API + UI) |
| Disbursement mail | Disbursement Mail screen, independent of sanction | P2-mail tests |

### Page 4 — Document Verification checklist
| # | Item | Feature | Tests |
|---|---|---|---|
| 1 | Aadhaar | Tracked as document status (no external authentication) | P4-1/2 |
| 2 | PAN | Same | P4-1/2 |
| 3 | Employment proof (ID card / offer letter) | Either one satisfies | P4-3 |
| 4 | Salary slips | 3 to 6 files | P4-4/5 |
| 5 | Bank statements | 3 to 6 files | P4-4/5 |
| 6 | Residence proof (bill if owned / rent agreement if rented) | Switches with residence type | P4-6 |
| 7 | Email | Tracked and verifiable | P4-7..10 |
| 8 | Home address | Same | P4-7..10 |
| 9 | Office address | Same | P4-7..10 |
| 10 | Salary date | Same | P4-7..10 |

Also covered: completion %, pending and missing counts; agents can upload but cannot verify.

### Other requirements
Role and permission enforcement (admin / agent, individual toggles) in navigation, pages and APIs: `access.spec.ts`, `flow.test.ts`. Firestore/Storage rules deny all client access: `rules.test.ts`. Audit logs and notifications: `flow.test.ts`.

## 3. Bugs found by testing and fixed
- Date validator accepted 2026-02-30.
- Partial customer update wiped optional fields via schema defaults.
- Inquiry update read after write inside a transaction, so stale-info invalidation failed.
- Lint violations (set-state-in-effect) in several components.

## 4. Agent account check (real project)
`animis2304@gmail.com` signs in and receives role AGENT with the default permission set: inquiry view/create/edit, documents view/upload/download, application view, collections view.
- Allowed (200): inquiries, dashboard, documents queue, applications, daily collections, EMIs, defaulters, settings read.
- Blocked (403): Sanction Mail, Disbursement Mail, Daily Sales, Agents.

To let this agent test Sanction/Disbursement mail or Daily Sales, an admin must enable those permissions on the Agents page.

## 5. Known limitations
- Sanction/Disbursement mail is recorded as sent after the user sends it from their email client (mailto). The server sends no email. SMTP/SendGrid credentials are needed for server-side sending.
- Firestore is in `nam5` (US). Latency from India is about 0.7 to 1.1 s per request. Use `asia-south1` for production (needs a new database).
- Aadhaar/PAN are not verified with external services, by design.
- One test inquiry (INQ-000001 "Smoke Test") remains in the real database and can be archived or deleted by admin.

## 6. Before client handover
- Rotate the service-account key and change the admin and agent passwords, since they appeared in chat.
- Confirm Email/Password provider is enabled in Firebase Auth.
- Choose hosting and set `CRON_SECRET` and environment variables per `DEPLOYMENT.md`.

## 7. Reproduce
Emulators (needs JDK 21+): `npm run test:ci`.
Real project: `npm run real:snapshot`, build and start, set `REAL_FIREBASE_API_KEY`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`, `CRON_SECRET`, run `npx vitest run tests/unit tests/api/flow.test.ts tests/api/notebook.test.ts` and `npx playwright test`, then `npm run real:cleanup`.
