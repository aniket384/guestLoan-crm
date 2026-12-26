import type { CaseStatus, DocStatus, ExtensionStatus, InquiryStatus, PaymentStatus, PtpStatus, Role, VisitStatus } from "./constants";

export type UserDoc = {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  active: boolean;
  permissions: string[];
  /** Sessions created before this epoch-ms are invalid (set on password reset, deactivation, admin revoke). */
  sessionsValidFromMs?: number;
  createdAt: string;
  updatedAt: string;
};

export type CustomerDoc = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  officeAddress?: string;
  pan?: string;
  residenceType?: "Owned" | "Rented";
  salaryDate?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type InquiryDoc = {
  id: string;
  inquiryNo: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  status: InquiryStatus;
  remarks: string;
  archived: boolean;
  /** Requested loan amount and customer monthly salary, in minor units (₹ × 100). */
  loanRequirementMinor?: number | null;
  monthlySalaryMinor?: number | null;
  /** Case lifecycle, separate from inquiry status. Missing on legacy records = FRESH. */
  caseStatus?: CaseStatus;
  caseDetails?: {
    reloan?: { newLoanRequirementMinor: number; reloanDate: string; remarks: string };
    partClosed?: { amountMinor: number; remainingMinor: number; remarks: string; approvedBy: string; approvedByName: string; approvedAt: string };
    closed?: { reason: string; confirmedBy: string; confirmedByName: string; confirmedAt: string };
  };
  /** Set when the inquiry/application was rejected; reopening is an explicit, audited action. */
  rejected?: boolean;
  rejection?: { reason: string; remarks: string; rejectedBy: string; rejectedByName: string; rejectedAt: string } | null;
  createdDate: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type DocFile = { path: string; name: string; size: number; contentType: string; uploadedAt: string; uploadedBy: string };

export type DocumentDoc = {
  id: string;
  inquiryId: string;
  customerId: string;
  itemKey: string;
  status: DocStatus;
  files: DocFile[];
  rejectionReason?: string | null;
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  updatedAt: string;
};

export type EmiDoc = {
  id: string;
  inquiryId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  installmentNo: number;
  dueDate: string;
  amountMinor: number;
  /** Sum of VERIFIED payment allocations only. */
  paidMinor: number;
  open: boolean;
  /** Loan linkage and schedule split (absent on legacy ad-hoc EMIs). */
  loanId?: string;
  loanNo?: string;
  scheduleVersion?: number;
  principalMinor?: number;
  interestMinor?: number;
  /** True when a loan extension replaced this unpaid installment. Kept for history; never collectable. */
  superseded?: boolean;
  supersededAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type CollectionDoc = {
  id: string;
  emiId: string;
  inquiryId: string;
  customerId: string;
  customerName: string;
  assignedAgentId: string | null;
  amountMinor: number;
  collectedDate: string;
  transactionId: string;
  platform: string;
  paymentMode: string;
  enteredBy: string;
  enteredByName: string;
  remarks: string;
  createdAt: string;
  /** Missing on legacy records = VERIFIED. Only VERIFIED allocations are reflected in EmiDoc.paidMinor. */
  verificationStatus?: PaymentStatus;
  proofPath?: string | null;
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  reversedBy?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
};

export type BankAccountDoc = {
  id: string; inquiryId: string; customerId: string; customerName: string; assignedAgentId: string | null;
  accountType: "Savings" | "Salary"; bankName: string; accountHolder: string; accountNumber: string; ifsc: string; branch: string;
  createdBy: string; createdByName: string; createdAt: string; updatedAt: string;
};
export type ChequeDoc = {
  id: string; inquiryId: string; bankAccountId: string; customerId: string; customerName: string; assignedAgentId: string | null;
  chequeNo: string; chequeDate: string | null; amountMinor: number | null; purpose: string; status: "Held" | "Presented" | "Cleared" | "Returned";
  remarks: string; createdBy: string; createdByName: string; createdAt: string; updatedAt: string;
};

export type LoanDoc = {
  id: string;
  loanNo: string;
  inquiryId: string;
  customerId: string;
  customerName: string;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  loanAmountMinor: number;
  disbursedAmountMinor: number;
  disbursementDate: string;
  processingFeeMinor: number;
  /** Flat annual rate in percent (interest = principal × rate × years). */
  annualRatePct: number;
  tenureMonths: number;
  emiAmountMinor: number;
  firstEmiDate: string;
  scheduleVersion: number;
  loanType?: "FRESH" | "RELOAN";
  closedAt?: string | null;
  status: "ACTIVE" | "CLOSED";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PtpDoc = {
  id: string; inquiryId: string; loanId?: string | null; loanNo?: string | null; emiId: string; customerId: string; customerName: string;
  assignedAgentId: string | null; ptpDate: string; promisedAmountMinor: number; status: PtpStatus; followUpStatus: string; remarks: string;
  recordedBy: string; recordedByName: string; createdAt: string; updatedAt: string; resolvedAt?: string | null;
};

export type CallDoc = {
  id: string; inquiryId: string; loanId?: string | null; loanNo?: string | null; customerId: string; customerName: string;
  assignedAgentId: string | null; assignedAgentName: string | null; callAt: string; callStatus: string; feedback: string;
  followUpDate: string | null; remarks: string; createdBy: string; createdByName: string; createdAt: string;
};

export type VisitDoc = {
  id: string; inquiryId: string; loanId?: string | null; loanNo?: string | null; customerId: string; customerName: string;
  assignedAgentId: string | null; assignedAgentName: string | null; assignedBy: string; scheduledFor?: string | null;
  status: VisitStatus; visitType: "Home" | "Office" | null; visitAt: string | null; remarks: string;
  photoPaths: string[];
  location: { latitude: number | null; longitude: number | null; accuracyM?: number | null; address: string; source: "gps" | "manual" } | null;
  createdAt: string; updatedAt: string;
};

export type ExtensionDoc = {
  id: string; loanId: string; loanNo: string; inquiryId: string; customerId: string; customerName: string; status: ExtensionStatus;
  originalLoanAmountMinor: number; originalStartDate: string; originalEndDate: string; outstandingMinor: number;
  existingEmiMinor: number; existingTenureMonths: number; requestedExtraMonths: number; proposedEmiMinor: number; reason: string;
  requestedBy: string; requestedByName: string; requestedAt: string;
  extensionFeeMinor?: number | null; approvedExtraMonths?: number | null; approvedEmiMinor?: number | null; approvedBy?: string | null; approvedByName?: string | null; approvedAt?: string | null;
  approvalRemarks?: string | null; rejectionReason?: string | null; implementedAt?: string | null; implementedBy?: string | null; effectiveDate?: string | null;
  fromScheduleVersion?: number | null; toScheduleVersion?: number | null; createdAt: string; updatedAt: string;
};
export type { InquiryStatus, DocStatus, Role };
