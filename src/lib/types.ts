import type { DocStatus, InquiryStatus, Role } from "./constants";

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
  paidMinor: number;
  open: boolean;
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
};
export type { InquiryStatus, DocStatus, Role };
