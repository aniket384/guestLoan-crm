# API reference (additions)

All routes are under `/api`, return JSON, require a session cookie, and check permissions before parsing the body. Agents only reach records assigned to them (otherwise 404). List endpoints take `limit` and `offset` and return `meta {returned, matched, limit, offset, hasMore, incomplete}`.

## Inquiries, rejection, case, KYC
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET/POST | `/inquiries` | inquiry.view / inquiry.create | New fields `loanRequirement`, `monthlySalary`; filters `caseStatus`, `rejected`, `agentId` |
| PATCH | `/inquiries/[id]/kyc` | inquiry.edit or documents.upload | PAN, office address, residence type (kept out of the inquiry form) |
| POST | `/inquiries/[id]/reject` | application.edit | reason must be in settings; Approved/Completed cannot be rejected |
| POST | `/inquiries/[id]/reopen` | admin | reason required; logged |
| GET | `/inquiries/[id]/rejections` | inquiry.view | history |
| GET/POST | `/inquiries/[id]/case` | cases.view / cases.update_status | status + details (RELOAN: `details.reloan {newLoanRequirement, reloanDate, remarks}`); PART_CLOSED and CLOSED also need cases.approve |

## Payments and Promise to Pay
| Method | Path | Permission |
|---|---|---|
| POST | `/collections` | collections.record_payment (creates PENDING_VERIFICATION) |
| GET | `/payments?status=` | payments.view |
| POST | `/payments/[id]/verify` , `/reject` | payments.verify (not your own entry unless admin) |
| POST | `/payments/[id]/reverse` | payments.reverse |
| GET/POST | `/payments/[id]/proof` | payments.view / owner or admin |
| GET/POST | `/ptp` | ptp.view / ptp.manage |
| PATCH | `/ptp/[id]` | ptp.manage |
| GET | `/emis?status=part_paid\|new_ptp\|…` | collections.view |

## Loans and extensions
| Method | Path | Permission |
|---|---|---|
| GET/POST | `/loans` | loans.view / loans.manage |
| GET | `/loans/[id]` | loans.view (schedule, history, summary) |
| GET/POST | `/loans/[id]/extensions` | loans.view / loans.extend_request |
| GET | `/extensions?status=` | loans.view |
| GET/PATCH | `/extensions/[id]` | loans.view / requester (draft only) |
| POST | `/extensions/[id]/submit` | requester |
| POST | `/extensions/[id]/cancel` | requester or admin |
| POST | `/extensions/[id]/review`, `/approve`, `/reject`, `/implement` | loans.extend_approve |

## Field visits and calls
| Method | Path | Permission |
|---|---|---|
| GET/POST | `/visits` | visits.view / visits.assign |
| GET/PATCH | `/visits/[id]` | visits.view / visits.assign |
| POST | `/visits/[id]/record` | visits.record |
| POST | `/visits/[id]/photos` | visits.record (max 5, jpeg/png/webp, 10 MB) |
| GET | `/visits/[id]/photos/[index]` | visits.view (authorised streaming) |
| GET/POST | `/calls` | calls.view / calls.manage |
| GET/PATCH | `/calls/[id]` | calls.view / calls.manage |
| POST | `/calls/[id]/complete-follow-up` | calls.manage |

## Other
`/cron/notifications` (Bearer `CRON_SECRET`) also sweeps missed PTPs. `/settings` accepts `callStatuses`, `callFeedback`, `rejectionReasons`.

## Bank accounts and cheques
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/inquiries/[id]/bank-accounts` | bank.view | accounts with their cheques; account number masked unless bank.view_full |
| POST | `/inquiries/[id]/bank-accounts` | bank.manage | `accountType` Savings or Salary (one each per inquiry, else 409), `bankName`, `accountHolder`, `accountNumber`, `ifsc`, `branch` |
| PATCH | `/bank-accounts/[id]` | bank.manage | edit details; the type is fixed |
| POST | `/bank-accounts/[id]/cheques` | bank.manage | `chequeNo` (6 digits, unique per account, else 409), optional `chequeDate` and `amount`, `purpose`, `remarks`; starts as Held |
| PATCH | `/cheques/[id]` | bank.manage | edit details or move `status`: Held → Presented → Cleared or Returned, Held → Returned; final states only accept remarks |

Agents only reach inquiries assigned to them (otherwise 404). Archived inquiries are read-only (400). There is no delete endpoint.

## Loan pricing rules
`GET/PUT /api/settings` carries `loanRules: { lateFee: { mode: OFF|FLAT|PERCENT, value, graceDays }, foreclosureChargePct, extensionFee: { mode, value } }` (PUT admin only). FLAT values are rupees. `GET /api/emis` rows include `lateFeeMinor`; `GET /api/loans/:id` includes `summary.lateFeesMinor` and `foreclosure` (active loans); approved extensions carry `extensionFeeMinor`.
