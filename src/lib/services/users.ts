import "server-only";
import { adminAuth } from "@/lib/firebase/admin";
import { audit, db, COL, nowIso, plain } from "./base";
import { ALL_PERMISSIONS, DEFAULT_AGENT_PERMISSIONS } from "@/lib/constants";
import { ApiError, badRequest, notFound } from "@/lib/auth/guard";
import { revokeAllSessions, type SessionUser } from "@/lib/auth/session";
import type { UserDoc } from "@/lib/types";

const clean = (perms: string[]) => [...new Set(perms)].filter((p) => ALL_PERMISSIONS.includes(p));

export async function listUsers(role?: "AGENT" | "ADMIN"): Promise<UserDoc[]> {
  let q: FirebaseFirestore.Query = db().collection(COL.users);
  if (role) q = q.where("role", "==", role);
  const snap = await q.get();
  return snap.docs.map((d) => plain<UserDoc>(d.data(), d.id)).map((u) => { const c = { ...u } as UserDoc; delete c.sessionsValidFromMs; return { ...c, uid: c.uid ?? (u as unknown as { id: string }).id }; }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Lightweight directory for assignment dropdowns (no permissions exposed). */
export async function agentDirectory() {
  const users = await listUsers("AGENT");
  return users.filter((u) => u.active).map((u) => ({ uid: u.uid, name: u.name }));
}

export async function getUser(uid: string): Promise<UserDoc | null> {
  const s = await db().collection(COL.users).doc(uid).get();
  return s.exists ? ({ ...(s.data() as UserDoc), uid }) : null;
}

export async function createAgent(actor: SessionUser, input: { name: string; email: string; password: string; phone: string; permissions?: string[] }) {
  let authUser;
  try {
    authUser = await adminAuth().createUser({ email: input.email, password: input.password, displayName: input.name, disabled: false });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "auth/email-already-exists") throw new ApiError(409, "Email already in use");
    throw e;
  }
  const now = nowIso();
  const doc: UserDoc = {
    uid: authUser.uid,
    name: input.name,
    email: input.email,
    phone: input.phone,
    role: "AGENT",
    active: true,
    permissions: clean(input.permissions ?? DEFAULT_AGENT_PERMISSIONS),
    createdAt: now,
    updatedAt: now,
  };
  await db().collection(COL.users).doc(authUser.uid).set(doc);
  await audit(actor, "agent.create", "user", authUser.uid, `Created agent ${input.name}`);
  return doc;
}

/** Admin action: sign an agent out of every device now. */
export async function revokeAgentSessions(actor: SessionUser, uid: string) {
  const existing = await getUser(uid);
  if (!existing) throw notFound("User not found");
  if (existing.role !== "AGENT") throw badRequest("Only agent sessions can be revoked here");
  await revokeAllSessions(uid);
  await audit(actor, "auth.sessions_revoked", "user", uid, `Sessions revoked for ${existing.name} (admin action)`);
  return { ok: true };
}

export async function updateAgent(
  actor: SessionUser,
  uid: string,
  patch: { name?: string; email?: string; phone?: string; active?: boolean; permissions?: string[]; password?: string },
) {
  if (uid === actor.uid) throw badRequest("Admins cannot modify their own account here");
  const existing = await getUser(uid);
  if (!existing) throw notFound("Agent not found");
  if (existing.role !== "AGENT") throw badRequest("Only agents can be managed here");
  const upd: Partial<UserDoc> = { updatedAt: nowIso() };
  if (patch.name !== undefined) upd.name = patch.name;
  if (patch.phone !== undefined) upd.phone = patch.phone;
  if (patch.email !== undefined && patch.email !== existing.email) upd.email = patch.email;
  if (patch.active !== undefined) upd.active = patch.active;
  if (patch.permissions) upd.permissions = clean(patch.permissions);
  const authPatch: { displayName?: string; email?: string; disabled?: boolean; password?: string } = {};
  if (upd.email) authPatch.email = upd.email;
  if (patch.name) authPatch.displayName = patch.name;
  if (patch.active !== undefined) authPatch.disabled = !patch.active;
  if (patch.password) authPatch.password = patch.password;
  if (Object.keys(authPatch).length) {
    try { await adminAuth().updateUser(uid, authPatch); }
    catch (e) { if ((e as { code?: string })?.code === "auth/email-already-exists") throw new ApiError(409, "Email already in use"); throw e; }
  }
  const killSessions = patch.active === false || !!patch.password;
  if (killSessions) {
    await adminAuth().revokeRefreshTokens(uid).catch(() => {});
    upd.sessionsValidFromMs = Date.now(); // invalidates every existing server-side session in the same write
  }
  await db().collection(COL.users).doc(uid).update(upd);
  if (patch.name && patch.name !== existing.name) await renameAssigned(uid, patch.name);
  if (killSessions) await audit(actor, "auth.sessions_revoked", "user", uid, `Sessions revoked for ${existing.name} (${patch.password ? "password reset" : "deactivated"})`);
  if (patch.permissions) await audit(actor, "agent.permissions", "user", uid, `Updated permissions for ${existing.name}`, { permissions: upd.permissions });
  if (patch.active !== undefined) await audit(actor, patch.active ? "agent.activate" : "agent.deactivate", "user", uid, `${patch.active ? "Activated" : "Deactivated"} ${existing.name}`);
  return { ...existing, ...upd };
}

const ASSIGNED_COLLECTIONS = [COL.inquiries, COL.applications, COL.emiRecords, COL.loans] as const;

/**
 * Permanently deletes an agent's login and profile (admin only).
 * An agent who still owns inquiries, EMIs or loans is refused unless `unassign` is set, which moves those records to "Unassigned".
 * History, payments, audit entries and notes written by the agent are kept (they carry the agent's name).
 */
export async function deleteAgent(actor: SessionUser, uid: string, opts: { unassign: boolean }) {
  if (uid === actor.uid) throw badRequest("Admins cannot delete their own account");
  const existing = await getUser(uid);
  if (!existing) throw notFound("Agent not found");
  if (existing.role !== "AGENT") throw badRequest("Only agents can be deleted here");
  const snaps = await Promise.all(ASSIGNED_COLLECTIONS.map((c) => db().collection(c).where("assignedAgentId", "==", uid).get()));
  const counts = { inquiries: snaps[0].size, applications: snaps[1].size, emis: snaps[2].size, loans: snaps[3].size };
  const total = counts.inquiries + counts.emis + counts.loans;
  if (total > 0 && !opts.unassign) {
    throw new ApiError(409, `${existing.name} still has ${counts.inquiries} inquiries, ${counts.emis} EMIs and ${counts.loans} loans assigned. Reassign them first, or delete with "unassign" to move them to Unassigned.`);
  }
  if (opts.unassign) {
    const refs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
    for (let i = 0; i < refs.length; i += 400) {
      const b = db().batch();
      for (const r of refs.slice(i, i + 400)) b.update(r, { assignedAgentId: null, assignedAgentName: null, updatedAt: nowIso() });
      await b.commit();
    }
  }
  await revokeAllSessions(uid).catch(() => {});
  await adminAuth().revokeRefreshTokens(uid).catch(() => {});
  await adminAuth().deleteUser(uid).catch((e: { code?: string }) => { if (e?.code !== "auth/user-not-found") throw e; });
  await db().collection(COL.users).doc(uid).delete();
  await audit(actor, "agent.delete", "user", uid, `Deleted agent ${existing.name} (${existing.email})`, { unassigned: opts.unassign ? counts : null });
  return { ok: true, unassigned: opts.unassign ? counts : null };
}

/** Keeps the denormalised agent name on assigned records in step with a rename. */
async function renameAssigned(uid: string, name: string) {
  const snaps = await Promise.all(ASSIGNED_COLLECTIONS.map((c) => db().collection(c).where("assignedAgentId", "==", uid).get()));
  const refs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
  for (let i = 0; i < refs.length; i += 400) {
    const b = db().batch();
    for (const r of refs.slice(i, i + 400)) b.update(r, { assignedAgentName: name });
    await b.commit();
  }
}
