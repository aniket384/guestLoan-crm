/* Snapshot / cleanup around a test run against a REAL Firebase project.
   snapshot: records existing doc paths, Storage objects, Auth users and settings.
   cleanup : deletes everything created since the snapshot and restores systemSettings.
   Usage: tsx ... scripts/test-data.ts snapshot|cleanup <file> */
import fs from "fs";
import { adminAuth, bucket, db } from "../src/lib/firebase/admin";

const COLS = ["inquiries", "customers", "documents", "applications", "emiRecords", "collections", "paymentRecords", "notifications", "feeUpdates", "auditLogs", "users", "sessions", "rateLimits", "loans", "promisesToPay", "fieldVisits", "collectionCalls", "caseStatusHistory", "rejectionHistory", "loanExtensionRequests", "loanExtensionHistory"];

async function main() {
  const [mode, file] = process.argv.slice(2);
  if (!mode || !file) throw new Error("usage: test-data.ts snapshot|cleanup <file>");
  if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Refusing: emulator env is set; this script targets a real project.");
  const firestore = db();
  if (mode === "snapshot") {
    const snap: Record<string, unknown> = { cols: {}, settings: {} };
    for (const c of COLS) (snap.cols as Record<string, string[]>)[c] = (await firestore.collection(c).listDocuments()).map((d) => d.id);
    for (const d of (await firestore.collection("systemSettings").get()).docs) (snap.settings as Record<string, unknown>)[d.id] = d.data();
    snap.files = (await bucket().getFiles({ prefix: "documents/" }))[0].map((f) => f.name);
    snap.authUids = (await adminAuth().listUsers(1000)).users.map((u) => u.uid);
    fs.writeFileSync(file, JSON.stringify(snap));
    console.log("snapshot saved:", Object.fromEntries(COLS.map((c) => [c, (snap.cols as Record<string, string[]>)[c].length])));
    return;
  }
  const snap = JSON.parse(fs.readFileSync(file, "utf8"));
  const removed: Record<string, number> = {};
  for (const c of COLS) {
    const keep = new Set<string>(snap.cols[c]);
    const refs = (await firestore.collection(c).listDocuments()).filter((r) => !keep.has(r.id));
    for (let i = 0; i < refs.length; i += 25) await Promise.all(refs.slice(i, i + 25).map((r) => firestore.recursiveDelete(r)));
    removed[c] = refs.length;
  }
  const keepFiles = new Set<string>(snap.files);
  const files = (await bucket().getFiles({ prefix: "documents/" }))[0].filter((f) => !keepFiles.has(f.name));
  await Promise.all(files.map((f) => f.delete()));
  removed.storageFiles = files.length;
  const keepUids = new Set<string>(snap.authUids);
  const extra = (await adminAuth().listUsers(1000)).users.filter((u) => !keepUids.has(u.uid));
  for (const u of extra) await adminAuth().deleteUser(u.uid);
  removed.authUsers = extra.length;
  for (const d of await firestore.collection("systemSettings").listDocuments()) if (!(d.id in snap.settings)) await d.delete();
  for (const [id, data] of Object.entries(snap.settings)) await firestore.collection("systemSettings").doc(id).set(data as object);
  console.log("cleanup removed:", removed);
}
main().catch((e) => { console.error(e); process.exit(1); });
