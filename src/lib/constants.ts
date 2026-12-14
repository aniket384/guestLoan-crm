export const ROLES = ["ADMIN", "AGENT"] as const;
export type Role = (typeof ROLES)[number];

export const INQUIRY_STATUSES = [
  "In Process",
  "Documentation Pending",
  "Verification Pending",
  "Approved",
  "Completed",
] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const DOC_STATUSES = [
  "Not Uploaded",
  "Uploaded",
  "Pending Verification",
  "Verified",
  "Rejected",
  "Re-upload Required",
] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

/** Permission catalog: module -> actions. Key format "module.action". */
export const PERMISSION_CATALOG = {
  inquiry: { label: "Inquiry", actions: { view: "View", create: "Create", edit: "Edit", assign: "Assign agent", archive: "Archive" } },
  documents: { label: "Documents", actions: { view: "View", upload: "Upload", download: "Download", verify: "Verify" } },
  application: { label: "Application", actions: { view: "View", edit: "Edit status", approve: "Approve / Complete" } },
  sanction: { label: "Sanction Mail", actions: { view: "View", send: "Send / record mail" } },
  disbursement: { label: "Disbursement Mail", actions: { view: "View", send: "Send / record mail" } },
  sales: { label: "Daily Sales", actions: { view: "View", export: "Export CSV" } },
  collections: {
    label: "Collections",
    actions: { view: "View", manage_emi: "Manage EMI", record_payment: "Record payment", view_full_pan: "View full PAN", export: "Export CSV", manage_fees: "Manage fee updates" },
  },
  payments: { label: "Payment verification", actions: { view: "View pending", verify: "Verify / reject", reverse: "Reverse verified payment" } },
  ptp: { label: "Promise to Pay", actions: { view: "View", manage: "Record / follow up" } },
  calls: { label: "Collection Calls", actions: { view: "View", manage: "Log calls" } },
  visits: { label: "Field Visits", actions: { view: "View", assign: "Assign visits", record: "Record visit" } },
  cases: { label: "Case Management", actions: { view: "View", update_status: "Update case status", approve: "Approve part-close / close" } },
  bank: { label: "Bank accounts & cheques", actions: { view: "View (masked)", manage: "Add / edit", view_full: "View full account number" } },
  loans: { label: "Loans", actions: { view: "View", manage: "Create loan", extend_request: "Request extension", extend_approve: "Approve / implement extension" } },
} as const;
export type ModuleKey = keyof typeof PERMISSION_CATALOG;

export const ALL_PERMISSIONS: string[] = Object.entries(PERMISSION_CATALOG).flatMap(([m, d]) =>
  Object.keys(d.actions).map((a) => `${m}.${a}`),
);

export const DEFAULT_AGENT_PERMISSIONS = [
  "inquiry.view", "inquiry.create", "inquiry.edit",
  "documents.view", "documents.upload", "documents.download",
  "application.view",
  "collections.view",
  "payments.view", "ptp.view", "ptp.manage", "calls.view", "calls.manage", "visits.view", "visits.record", "cases.view", "loans.view", "bank.view", "bank.manage",
];

export type ChecklistItemDef = {
  key: string;
  label: string;
  kind: "document" | "info";
  group: string;
  required: boolean;
  /** only applies when customer.residenceType matches */
  residence?: "Owned" | "Rented";
  help?: string;
  multi?: boolean;
  /** Group where any one verified item satisfies the requirement (photo 4: "ID card / Offer letter"). */
  anyOf?: string;
};

/** Exact checklist from the fourth notebook photograph. */
export const CHECKLIST: ChecklistItemDef[] = [
  { key: "aadhaar", label: "Aadhaar authentication", kind: "document", group: "Identity", required: true, help: "Upload Aadhaar copy. Status tracking only; no UIDAI integration." },
  { key: "pan", label: "PAN", kind: "document", group: "Identity", required: true, help: "Upload PAN card. PAN number is held on the customer record." },
  { key: "emp_id_card", label: "Employee ID card", kind: "document", group: "Employment proof", required: true, anyOf: "employment", help: "Employee ID card or offer letter — either one is enough." },
  { key: "emp_offer_letter", label: "Offer letter", kind: "document", group: "Employment proof", required: true, anyOf: "employment", help: "Employee ID card or offer letter — either one is enough." },
  { key: "emp_other", label: "Other supporting employment proof", kind: "document", group: "Employment proof", required: false, help: "Only if required." },
  { key: "salary_slips", label: "Previous 3–6 months' salary slips", kind: "document", group: "Income", required: true, multi: true, help: "Upload 3 to 6 months." },
  { key: "bank_statements", label: "Previous 3–6 months' bank statements", kind: "document", group: "Income", required: true, multi: true, help: "Upload 3 to 6 months." },
  { key: "res_electricity", label: "Bill — electricity (if owned)", kind: "document", group: "Residence proof", required: true, residence: "Owned" },
  { key: "res_rent", label: "Rent agreement (if rented)", kind: "document", group: "Residence proof", required: true, residence: "Rented" },
  { key: "email", label: "Official / personal email ID", kind: "info", group: "Details", required: true },
  { key: "home_address", label: "Home address", kind: "info", group: "Details", required: true },
  { key: "office_address", label: "Office address", kind: "info", group: "Details", required: true },
  { key: "salary_date", label: "Salary date", kind: "info", group: "Details", required: true },
];

/** Case lifecycle (separate from the EMI/collection status below). */
export const CASE_STATUSES = ["FRESH", "ACTIVE", "RELOAN", "PART_CLOSED", "CLOSED"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
/** Allowed case transitions. CLOSED is terminal. */
export const CASE_TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  FRESH: ["ACTIVE", "CLOSED"],
  ACTIVE: ["RELOAN", "PART_CLOSED", "CLOSED"],
  RELOAN: ["ACTIVE", "PART_CLOSED", "CLOSED"],
  PART_CLOSED: ["ACTIVE", "CLOSED"],
  CLOSED: [],
};

/** Collection / EMI status (derived from EMI + verified payments + PTP). Never set by hand. */
export const COLLECTION_STATUSES = ["PAID", "OVERDUE", "NEW_PTP", "PART_PAID"] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];

export const PAYMENT_STATUSES = ["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "REVERSED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PTP_STATUSES = ["PENDING", "KEPT", "MISSED", "CANCELLED"] as const;
export type PtpStatus = (typeof PTP_STATUSES)[number];

export const VISIT_STATUSES = ["ASSIGNED", "VISITED", "NOT_AVAILABLE", "CANCELLED"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_TYPES = ["Home", "Office"] as const;

export const EXTENSION_STATUSES = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED", "IMPLEMENTED"] as const;
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

/** Configurable lists (editable in Settings). */
export const CALL_STATUS_DEFAULTS = ["Connected", "Not answered", "Busy", "Switched off", "Wrong number", "Callback requested"];
export const CALL_FEEDBACK_DEFAULTS = [
  "Customer promised payment", "Customer requested additional time", "Customer did not answer", "Customer requested a callback", "Customer disputed the outstanding amount",
];
export const REJECTION_REASON_DEFAULTS = [
  "Insufficient income", "Incomplete documents", "Failed verification", "Poor credit history", "Customer withdrew", "Duplicate inquiry", "Other",
];

export const EMI_PLATFORM_DEFAULTS = ["UPI", "Bank Transfer", "Cash", "Other"];
export const PAYMENT_MODE_DEFAULTS = ["UPI", "Bank Transfer", "Cash", "Cheque", "Other"];

export const ALLOWED_UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
