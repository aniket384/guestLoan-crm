"use client";
import { useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useDebounced, useFetch } from "./use-fetch";

export type PickedInquiry = { id: string; inquiryNo: string; customerName: string; assignedAgentId?: string | null; assignedAgentName?: string | null };

/** Customer lookup: type a name, phone or inquiry number, pick one result. */
export function InquiryPicker({ value, onChange }: { value: PickedInquiry | null; onChange: (i: PickedInquiry | null) => void }) {
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim(), 300);
  const res = useFetch<{ items: PickedInquiry[] }>(term.length >= 2 ? `/api/inquiries?q=${encodeURIComponent(term)}&limit=8` : null);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
        <span className="min-w-0 truncate"><b>{value.customerName}</b> <span className="text-slate-500">· {value.inquiryNo}{value.assignedAgentName ? ` · ${value.assignedAgentName}` : ""}</span></span>
        <button type="button" aria-label="Clear selection" onClick={() => onChange(null)} className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer name, phone or inquiry no." className="pl-9" aria-label="Search customer" autoComplete="off" />
      {term.length >= 2 && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm" role="listbox">
          {res.loading ? <li className="px-3 py-2 text-sm text-slate-500">Searching…</li>
            : res.error ? <li className="px-3 py-2 text-sm text-red-600">{res.error}</li>
            : !res.data?.items.length ? <li className="px-3 py-2 text-sm text-slate-500">No matching customers</li>
            : res.data.items.map((i) => (
              <li key={i.id} role="option" aria-selected={false}>
                <button type="button" onClick={() => { onChange(i); setQ(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <span className="font-medium">{i.customerName}</span> <span className="text-xs text-slate-500">{i.inquiryNo}{i.assignedAgentName ? ` · ${i.assignedAgentName}` : ""}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
