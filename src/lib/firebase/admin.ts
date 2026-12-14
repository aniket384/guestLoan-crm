import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

function init(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const storageBucket = process.env.FIREBASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  const usingEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (json) return initializeApp({ credential: cert(JSON.parse(json)), storageBucket });
  if (clientEmail && privateKey && projectId) {
    return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), storageBucket });
  }
  if (usingEmulator) return initializeApp({ projectId, storageBucket });
  // Falls back to Application Default Credentials (Cloud Run / GCP).
  return initializeApp({ projectId, storageBucket });
}

export const adminApp = () => init();
export const adminAuth = () => getAuth(init());
let configured = false;
export const db = () => {
  const f = getFirestore(init());
  if (!configured) {
    try {
      f.settings({ ignoreUndefinedProperties: true });
    } catch {
      /* already initialised (dev hot reload) */
    }
    configured = true;
  }
  return f;
};
export const bucket = () => getStorage(init()).bucket();

export const COL = {
  users: "users",
  roles: "roles",
  permissions: "permissions",
  inquiries: "inquiries",
  customers: "customers",
  documents: "documents",
  applications: "applications",
  emiRecords: "emiRecords",
  collections: "collections",
  paymentRecords: "paymentRecords",
  notifications: "notifications",
  feeUpdates: "feeUpdates",
  auditLogs: "auditLogs",
  systemSettings: "systemSettings",
  loans: "loans",
  promisesToPay: "promisesToPay",
  fieldVisits: "fieldVisits",
  collectionCalls: "collectionCalls",
  caseStatusHistory: "caseStatusHistory",
  rejectionHistory: "rejectionHistory",
  loanExtensionRequests: "loanExtensionRequests",
  loanExtensionHistory: "loanExtensionHistory",
  bankAccounts: "bankAccounts",
  cheques: "cheques",
} as const;
