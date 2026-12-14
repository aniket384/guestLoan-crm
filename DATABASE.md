# Database (Firestore)

The application uses Firebase Firestore through the Admin SDK in server route handlers. There is no Prisma schema and no SQL migration. "Migrations" are additive: new collections and new optional fields. No existing field was removed or renamed, and legacy documents keep working without a backfill.

Money is stored as integer minor units (₹ × 100) in fields ending in `Minor`. Dates are `YYYY-MM-DD` strings in the business timezone; timestamps are ISO strings. Clients never read Firestore directly (`firestore.rules` and `storage.rules` deny everything).

## Existing collections (extended, backwards compatible)
| Collection | New optional fields |
|---|---|
| `inquiries` | `loanRequirementMinor`, `monthlySalaryMinor`, `caseStatus` (missing = `FRESH`; FRESH/ACTIVE/RELOAN/PART_CLOSED/CLOSED), `caseDetails` (`reloan {newLoanRequirementMinor, reloanDate, remarks}`, `partClosed`, `closed`), `rejected`, `rejection` |
| `emiRecords` | `loanId`, `loanNo`, `scheduleVersion`, `principalMinor`, `interestMinor`, `superseded`, `supersededAt`, `pendingMinor`, `activePtp`, `ptpMissed` |
| `collections` | `verificationStatus` (missing = `VERIFIED`), `verifiedBy/At`, `rejectionReason`, `reversedBy/At/Reason`, `proofPath` + `proof` (private storage), `statusHistory[]` |
| `paymentRecords` | immutable duplicate-transaction ledger; a REJECTED payment releases its transaction key |
| `systemSettings/general` | `callStatuses`, `callFeedback`, `rejectionReasons` (configurable lists) |
| `systemSettings/counters` | `loan` counter next to `inquiry` |

`emiRecords.paidMinor` is the sum of **VERIFIED** allocations only. Pending payments are tracked in `pendingMinor` and never reduce the balance.

## New collections
| Collection | Purpose | Key fields |
|---|---|---|
| `loans` | Loan master created from an Approved/Completed inquiry | `loanNo` (LN-000001), `inquiryId`, `customerId`, `loanAmountMinor`, `disbursedAmountMinor`, `disbursementDate`, `processingFeeMinor`, `annualRatePct` (flat), `tenureMonths`, `emiAmountMinor`, `firstEmiDate`, `scheduleVersion`, `status` |
| `promisesToPay` | Promise to Pay | `emiId`, `inquiryId`, `loanNo`, `ptpDate`, `promisedAmountMinor`, `status` (PENDING/KEPT/MISSED/CANCELLED), `followUpStatus`, `recordedBy` |
| `fieldVisits` | Field visits | `assignedAgentId`, `status`, `visitType` (Home/Office), `visitAt`, `photoPaths[]` (private storage, never returned), `location {latitude, longitude, accuracyM, address, source: gps/manual}` |
| `collectionCalls` | Append-only call log | `callAt`, `callStatus`, `feedback`, `followUpDate`, `remarks`, `assignedAgentId`, `followUpOf` |
| `caseStatusHistory` | Append-only case history | `inquiryId`, `from`, `to`, `remarks`, `details`, `by`, `at` |
| `rejectionHistory` | Append-only rejection / reopen log | `inquiryId`, `action` (REJECT/REOPEN), `reason`, `remarks`, `by`, `at` |
| `loanExtensionRequests` | Extension requests | `loanId`, `status`, requested/approved tenure and EMI, approver, remarks, effective date |
| `loanExtensionHistory` | Snapshot written when an extension is implemented | previous tenure and EMI, row snapshots, schedule versions |

## Relationships
`customers` ← `inquiries` ← `loans` ← `emiRecords` ← `collections`. PTP, visits and calls reference `inquiryId` (and `emiId`/`loanId` when relevant). Referential integrity is enforced in services, inside Firestore transactions.

## Indexes
All new queries use equality filters with in-memory sorting, so `firestore.indexes.json` needed no new composite index.

## Storage (private)
`documents/…` (existing), `payment-proofs/<collectionId>/…`, `visit-photos/<visitId>/…`. Files are streamed only through authorised endpoints; no storage path or URL appears in any API response.

## Data safety
No destructive migration exists. Existing customers, payments, loans and EMIs are untouched. Historical verified payments are never edited or deleted; reversal and rejection add history instead.

## Bank accounts and cheques
| Collection | Purpose | Key fields |
|---|---|---|
| `bankAccounts` | Customer Savings / Salary account, one of each type per inquiry (document id `<inquiryId>_<type>`) | `inquiryId`, `customerId`, `assignedAgentId`, `accountType`, `bankName`, `accountHolder`, `accountNumber` (9–18 digits, sensitive), `ifsc`, `branch` |
| `cheques` | Cheques held against an account, unique per account and cheque number (document id `<accountId>_<chequeNo>`) | `bankAccountId`, `inquiryId`, `chequeNo`, `chequeDate`, `amountMinor`, `purpose`, `status` (Held, Presented, Cleared, Returned), `remarks`, `statusHistory[]` |

The full account number is returned only to callers with `bank.view_full` (admins have every permission); everyone else gets `XXXXXX` plus the last four digits. Audit entries and the inquiry activity feed hold the last four digits only. Cheques are never deleted; every status change is appended to `statusHistory`. Queries use a single equality filter, so no new index is needed.
