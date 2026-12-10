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

export const EMI_PLATFORM_DEFAULTS = ["UPI", "Bank Transfer", "Cash", "Other"];
export const PAYMENT_MODE_DEFAULTS = ["UPI", "Bank Transfer", "Cash", "Cheque", "Other"];

export const ALLOWED_UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
