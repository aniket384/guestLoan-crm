import "server-only";
import { db, COL, nowIso } from "./base";
import { ALL_PERMISSIONS, CALL_FEEDBACK_DEFAULTS, CALL_STATUS_DEFAULTS, DEFAULT_AGENT_PERMISSIONS, EMI_PLATFORM_DEFAULTS, PAYMENT_MODE_DEFAULTS, PERMISSION_CATALOG, REJECTION_REASON_DEFAULTS } from "@/lib/constants";
import { DEFAULT_TZ } from "@/lib/dates";
import { DEFAULT_LOAN_RULES, type LoanRules } from "@/lib/loan-rules";

export type Settings = {
  companyName: string;
  paymentPlatforms: string[];
  paymentModes: string[];
  callStatuses: string[];
  callFeedback: string[];
  rejectionReasons: string[];
  loanRules: LoanRules;
  reminderDaysBefore: number;
  feeReminderDays: number;
  timezone: string;
};

export const DEFAULT_SETTINGS: Settings = {
  companyName: "Rakshitdhan Micro Finance",
  paymentPlatforms: EMI_PLATFORM_DEFAULTS,
  paymentModes: PAYMENT_MODE_DEFAULTS,
  callStatuses: CALL_STATUS_DEFAULTS,
  callFeedback: CALL_FEEDBACK_DEFAULTS,
  rejectionReasons: REJECTION_REASON_DEFAULTS,
  loanRules: DEFAULT_LOAN_RULES,
  reminderDaysBefore: 3,
  feeReminderDays: 7,
  timezone: DEFAULT_TZ,
};

export async function getSettings(): Promise<Settings> {
  const snap = await db().collection(COL.systemSettings).doc("general").get();
  const merged = { ...DEFAULT_SETTINGS, ...(snap.exists ? (snap.data() as Partial<Settings>) : {}) };
  return { ...merged, loanRules: { ...DEFAULT_LOAN_RULES, ...merged.loanRules, lateFee: { ...DEFAULT_LOAN_RULES.lateFee, ...merged.loanRules?.lateFee }, extensionFee: { ...DEFAULT_LOAN_RULES.extensionFee, ...merged.loanRules?.extensionFee } } };
}

export async function saveSettings(s: Settings) {
  await db().collection(COL.systemSettings).doc("general").set({ ...s, updatedAt: nowIso() });
}

/** Seeds roles + permission catalog + default settings. Idempotent. */
export async function seedReference() {
  const batch = db().batch();
  batch.set(db().collection(COL.roles).doc("ADMIN"), { name: "ADMIN", description: "Full access to all modules", permissions: ALL_PERMISSIONS });
  batch.set(db().collection(COL.roles).doc("AGENT"), { name: "AGENT", description: "Access only to Admin-granted modules", permissions: DEFAULT_AGENT_PERMISSIONS });
  for (const [m, d] of Object.entries(PERMISSION_CATALOG)) {
    for (const [a, label] of Object.entries(d.actions)) {
      batch.set(db().collection(COL.permissions).doc(`${m}.${a}`), { module: m, action: a, label: `${d.label}: ${label}` });
    }
  }
  const ref = db().collection(COL.systemSettings).doc("general");
  if (!(await ref.get()).exists) batch.set(ref, { ...DEFAULT_SETTINGS, updatedAt: nowIso() });
  await batch.commit();
}
