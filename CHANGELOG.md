# Changelog

## Unreleased — Collections, field operations, cases and loan extension
### Added
- Payment verification (PENDING_VERIFICATION, VERIFIED, REJECTED, REVERSED), payment proof upload, derived collection statuses (PAID, OVERDUE, NEW_PTP, PART_PAID), Promise to Pay with missed-promise detection.
- Loans (flat-rate schedule), loan information page with full schedule, summary and payment history.
- Loan extension request, approval and implementation workflow with preserved history.
- Field visit management with private photos and consent-based GPS; collection call log with follow-ups.
- Case status management (FRESH, ACTIVE, RELOAN, PART_CLOSED, CLOSED) with history; inquiry and application rejection with configurable reasons and history.
- Inquiry fields: loan requirement and monthly salary. Settings: call statuses, call feedback, rejection reasons.
### Changed
- Inquiry form no longer collects PAN, office address or residence type; they move to a KYC details card and stay on the customer record.
- Payments no longer change the EMI balance until verified.
### Notes
- Existing data needs no migration. Documents without a verification status count as verified; inquiries without a case status read as FRESH.

## Loan labels and EMI create guards
- Loans now show Fresh / Reloan / Extend / Close instead of Active / Closed (list, loan card, loan page, filter). `loanType` (FRESH/RELOAN) is stored on new loans; Extend = schedule revised by an extension.
- `POST /api/emis` continues numbering after existing EMIs, rejects a duplicate installment number (409), and refuses manual EMIs on an inquiry with an active loan (409). EMI rows on the inquiry page show the loan number.
- Inquiry EMI rows and the loan schedule now show the collection status (Paid / Overdue / New PTP / Part paid / Due today / Upcoming). Previously an overdue, partly paid EMI showed only "Overdue".
- Added browser tests (`e2e/ui-flows.spec.ts`): add EMI, part payment + admin verification, promise to pay, call log, bank account + cheque, reject/reopen, loan extension request, loan label filter, 390px overflow check.
- Fix: field-visit GPS capture was blocked by the `Permissions-Policy: geolocation=()` header. It is now `geolocation=(self)` (and `camera=(self)`); microphone stays disabled.
- Loan lifecycle: a loan now closes automatically when its last installment payment is verified (`closedAt` set, audit `loan.close`) and reopens if that payment is reversed. A closed loan can be followed by a new loan on the same customer (labelled Reloan). "Add EMI" is hidden on inquiries that have a loan, because the loan owns the schedule.
- Loan pricing rules (Settings → Loan pricing rules, admin only, all OFF by default): late fee (flat ₹ or %, grace days) shown on overdue EMIs, foreclosure charge % in a "Foreclosure quote" card on the loan page, extension fee recorded on approval. These are quotes: they never change an EMI balance or status on their own. Values are not invented; the client must set them.
- EMI correction: Edit and Delete buttons on the inquiry EMI schedule (and Collection Management) for manual EMIs with no payments. Edit changes number, due date and amount (duplicate numbers rejected, before/after recorded in audit). Loan schedule rows, EMIs with payments (verified or pending) and superseded rows cannot be edited or deleted.
- Client changes: (1) Admin can edit (name, email, phone) and permanently delete agents on Agent Management; delete is refused while records are assigned unless "unassign" is chosen; renames update the agent name on assigned records. (2) Sanction mail is sent from sales@guestloan.com via SMTP (`SMTP_HOST/PORT/USER/PASS` env; without them it falls back to "Mark as sent", recorded only). (3) Company name is now "Rakshitdhan Micro Finance" (login, title, sidebar, README, default setting; mail signatures use the Settings company name).
- Removed the Sanction Mail feature (page, nav item, `/api/mail/sanction`, `sanction.*` permissions) and the SMTP sender added for it: agents send the sanction mail separately, outside the CRM. Disbursement Mail is unchanged. Existing `sanctionMail` data on applications and stale `sanction.*` permission strings are left in place and are harmless.
