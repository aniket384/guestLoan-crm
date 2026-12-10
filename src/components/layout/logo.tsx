export function Logo({ name = "LoanDesk", compact = false }: { name?: string; compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-700 to-indigo-950 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 18V9l8-5 8 5v9" /><path d="M9 18v-5h6v5" /><path d="M3 18h18" />
        </svg>
      </span>
      {!compact && <span className="truncate text-base font-semibold tracking-tight text-slate-900">{name}</span>}
    </span>
  );
}
