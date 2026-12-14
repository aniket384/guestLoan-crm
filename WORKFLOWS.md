# Business workflows

## Payment and verification
1. An agent with `collections.record_payment` records a payment. It starts `PENDING_VERIFICATION`; the EMI balance is unchanged.
2. A different user with `payments.verify` (or an admin) verifies it. The amount is applied to the EMI inside a transaction. If it would exceed the balance, it fails with 409.
3. `REJECTED` payments are kept, never counted, and free their transaction ID. `VERIFIED` payments can be `REVERSED` (reason required): the balance is restored, the record stays.
4. Dashboards, daily collections, exports and defaulters count only verified payments.

## Collection status (derived, never set by hand)
`PAID` > `NEW_PTP` (active promise) > `PART_PAID` (verified part payment) > `OVERDUE` > due today > upcoming. A PTP never changes the balance. A pending PTP whose date passes while the EMI is open reads as `MISSED`, and the notification sweep saves it.

## Case status (separate from EMI status)
`FRESH → ACTIVE`; `ACTIVE → RELOAN | PART_CLOSED | CLOSED`; `RELOAN → ACTIVE | PART_CLOSED | CLOSED`; `PART_CLOSED → ACTIVE | CLOSED`; `CLOSED` is final. RELOAN (a new loan to the same customer) needs the new loan requirement, the reloan date (not in the future) and remarks. PART_CLOSED needs amount, remaining and remarks, and approval. CLOSED needs a reason and explicit confirmation. Every change is appended to history.

## Rejection
An inquiry or application is rejected with a configured reason and remarks. While rejected it cannot be approved, reassigned, or have its case changed. Only an admin can reopen it, with a reason, and the reopen is recorded.

## Loan and extension
1. Admin creates a loan from an Approved/Completed, non-rejected inquiry. The flat-rate schedule is generated: interest = principal × rate × years; EMI = (principal + interest) / tenure.
2. Extension: `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → IMPLEMENTED`, or `REJECTED` / `CANCELLED`. Only an approver can review, approve, reject or implement. Nothing happens automatically.
3. Implementation, in one transaction: unpaid installments are marked superseded (their payments stay), a new schedule version is created from the approver's EMI and tenure, and the old and new schedules are kept in history. Approval refuses terms that would write off any balance.

## Field visits and calls
A visit is assigned to an agent, then recorded with status, Home/Office type, remarks, up to five private photos, and a location. GPS is requested only when the user clicks the button; a manual address is always available. Calls form an append-only log with configurable status and feedback lists; follow-ups are completed by appending a new call.
