/* Seed roles, permission catalog, settings and the first ADMIN user.
   Usage: SEED_ADMIN_EMAIL=.. SEED_ADMIN_PASSWORD=.. npm run seed */
import { adminAuth, db, COL } from "../src/lib/firebase/admin";
import { seedReference } from "../src/lib/services/settings";

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || "Administrator";
  if (!email || !password) throw new Error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required");
  await seedReference();
  let uid: string;
  try {
    uid = (await adminAuth().getUserByEmail(email)).uid;
  } catch {
    uid = (await adminAuth().createUser({ email, password, displayName: name })).uid;
  }
  const now = new Date().toISOString();
  await db().collection(COL.users).doc(uid).set({ uid, name, email, role: "ADMIN", active: true, permissions: [], createdAt: now, updatedAt: now }, { merge: true });
  console.log(`Seeded. Admin: ${email} (${uid})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
