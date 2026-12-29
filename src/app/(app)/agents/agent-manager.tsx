"use client";
import "@/lib/zod-config";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { KeyRound, LogOut, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/badge";
import { Empty, TableSkeleton } from "@/components/ui/states";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";
import { PERMISSION_CATALOG } from "@/lib/constants";
import type { UserDoc } from "@/lib/types";

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter a name"),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters"),
  phone: z.string().trim().max(20).optional(),
});
type CreateV = z.infer<typeof createSchema>;

function PermissionEditor({ agent, onClose, onSaved }: { agent: UserDoc; onClose: () => void; onSaved: () => void }) {
  const [perms, setPerms] = useState<Set<string>>(new Set(agent.permissions));
  const [busy, setBusy] = useState(false);
  const toggle = (k: string, on: boolean) => setPerms((p) => { const n = new Set(p); if (on) n.add(k); else n.delete(k); return n; });
  const setAll = (m: string, on: boolean) => setPerms((p) => { const n = new Set(p); Object.keys(PERMISSION_CATALOG[m as keyof typeof PERMISSION_CATALOG].actions).forEach((a) => (on ? n.add(`${m}.${a}`) : n.delete(`${m}.${a}`))); return n; });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} wide title={`Permissions — ${agent.name}`} description="Toggle each permission individually. Changes apply on the agent's next request.">
      <div className="space-y-4">
        {Object.entries(PERMISSION_CATALOG).map(([m, def]) => {
          const keys = Object.keys(def.actions).map((a) => `${m}.${a}`);
          const allOn = keys.every((k) => perms.has(k));
          return (
            <fieldset key={m} className="rounded-lg border border-slate-200">
              <legend className="sr-only">{def.label}</legend>
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2">
                <span className="text-sm font-semibold text-slate-800">{def.label}</span>
                <button type="button" className="text-xs font-medium text-indigo-700" onClick={() => setAll(m, !allOn)}>{allOn ? "Disable all" : "Enable all"}</button>
              </div>
              <div className="grid gap-x-6 gap-y-1 p-3 sm:grid-cols-2">
                {Object.entries(def.actions).map(([a, label]) => {
                  const k = `${m}.${a}`;
                  return (
                    <label key={k} className="flex items-center justify-between gap-3 py-1.5 text-sm text-slate-700">
                      <span>{label}</span>
                      <Switch checked={perms.has(k)} onCheckedChange={(c) => toggle(k, c)} aria-label={`${def.label}: ${label}`} />
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true);
            const ok = await act(() => api(`/api/agents/${agent.uid}`, { method: "PATCH", json: { permissions: [...perms] } }), "Permissions saved");
            setBusy(false);
            if (ok) { onSaved(); onClose(); }
          }}>Save permissions</Button>
        </div>
      </div>
    </Modal>
  );
}

export function AgentManager() {
  const { data, loading, reload } = useFetch<{ items: UserDoc[] }>("/api/agents");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<UserDoc | null>(null);
  const [pwFor, setPwFor] = useState<UserDoc | null>(null);
  const [newPw, setNewPw] = useState("");
  const [edit, setEdit] = useState<{ agent: UserDoc; name: string; email: string; phone: string } | null>(null);
  const [del, setDel] = useState<{ agent: UserDoc; unassign: boolean; error: string } | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<CreateV>({ resolver: zodResolver(createSchema) });
  const agents = data?.items.filter((u) => u.role === "AGENT") ?? [];
  const admins = data?.items.filter((u) => u.role === "ADMIN") ?? [];

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New agent</Button></div>
      <Card>
        {loading && !data ? <TableSkeleton /> : !agents.length ? <Empty title="No agents yet" hint="Create an agent, then choose which modules they can use." /> : (
          <ul className="divide-y divide-slate-100">
            {agents.map((a) => (
              <li key={a.uid} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5" data-testid={`agent-${a.email}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><span className="truncate text-sm font-medium text-slate-900">{a.name}</span><StatusBadge status={a.active ? "Active" : "Inactive"} /></div>
                  <p className="truncate text-xs text-slate-500">{a.email} · {a.permissions.length} permission(s)</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-500">Active
                    <Switch checked={a.active} aria-label={`Active: ${a.name}`} onCheckedChange={async (c) => { await act(() => api(`/api/agents/${a.uid}`, { method: "PATCH", json: { active: c } }), c ? "Agent activated" : "Agent deactivated"); reload(); }} />
                  </label>
                  <Button size="sm" variant="secondary" onClick={() => setEdit({ agent: a, name: a.name, email: a.email, phone: a.phone ?? "" })}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(a)}><ShieldCheck className="h-3.5 w-3.5" /> Permissions</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setPwFor(a); setNewPw(""); }}><KeyRound className="h-3.5 w-3.5" /> Reset password</Button>
                  <Button size="sm" variant="ghost" onClick={() => act(() => api(`/api/agents/${a.uid}/sessions`, { method: "DELETE" }), "Signed out everywhere")}><LogOut className="h-3.5 w-3.5" /> Sign out everywhere</Button>
                  <Button size="sm" variant="ghost" aria-label={`Delete ${a.name}`} onClick={() => setDel({ agent: a, unassign: false, error: "" })}><Trash2 className="h-3.5 w-3.5 text-red-600" /> Delete</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {!!admins.length && <p className="text-xs text-slate-500">Administrators ({admins.map((a) => a.name).join(", ")}) always have full access and cannot be restricted here.</p>}

      <Modal open={creating} onOpenChange={(o) => { setCreating(o); if (!o) reset(); }} title="New agent" description="The agent starts with a basic permission set. Adjust it afterwards.">
        <form noValidate className="space-y-4" onSubmit={handleSubmit(async (v) => {
          const ok = await act(() => api("/api/agents", { method: "POST", json: v }), "Agent created");
          if (ok) { setCreating(false); reset(); reload(); }
        })}>
          <Field label="Full name *" error={errors.name?.message}><Input {...register("name")} /></Field>
          <Field label="Email *" error={errors.email?.message}><Input type="email" autoComplete="off" {...register("email")} /></Field>
          <Field label="Temporary password *" error={errors.password?.message}><Input type="password" autoComplete="new-password" {...register("password")} /></Field>
          <Field label="Phone"><Input {...register("phone")} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" onClick={() => setCreating(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Create agent</Button></div>
        </form>
      </Modal>
      {editing && <PermissionEditor agent={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      <Modal open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title="Edit agent" description={edit?.agent.email}>
        {edit && (
          <div className="space-y-4">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email (login)" hint="Changing this changes the agent's login email."><Input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label="Phone"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
              <Button disabled={edit.name.trim().length < 2 || !edit.email.includes("@")} onClick={async () => {
                const ok = await act(() => api(`/api/agents/${edit.agent.uid}`, { method: "PATCH", json: { name: edit.name, email: edit.email, phone: edit.phone } }), "Agent updated");
                if (ok) { setEdit(null); reload(); }
              }}>Save changes</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete agent?" description={del?.agent.name}>
        {del && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">This permanently removes {del.agent.name}&apos;s login. History, payments and audit entries are kept. To stop access without deleting, use the Active switch instead.</p>
            {del.error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{del.error}</div>}
            <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1 h-4 w-4" checked={del.unassign} onChange={(e) => setDel({ ...del, unassign: e.target.checked })} /> Move this agent&apos;s inquiries, EMIs and loans to &quot;Unassigned&quot;</label>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setDel(null)}>Cancel</Button>
              <Button variant="destructive" onClick={async () => {
                try { await api(`/api/agents/${del.agent.uid}?unassign=${del.unassign}`, { method: "DELETE" }); const { toast } = await import("@/components/ui/toast"); toast.success("Agent deleted"); setDel(null); reload(); }
                catch (x) { setDel({ ...del, error: x instanceof Error ? x.message : "Failed to delete" }); }
              }}>Delete agent</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!pwFor} onOpenChange={(o) => !o && setPwFor(null)} title="Reset password" description={pwFor?.name}>
        <div className="space-y-4">
          <Field label="New password" hint="At least 8 characters. The agent is signed out immediately."><Input type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setPwFor(null)}>Cancel</Button>
            <Button disabled={newPw.length < 8} onClick={async () => { const ok = await act(() => api(`/api/agents/${pwFor!.uid}`, { method: "PATCH", json: { password: newPw } }), "Password reset"); if (ok) setPwFor(null); }}>Reset password</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
