import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export const metadata = { title: "Access denied" };
export const dynamic = "force-dynamic"; // per-request CSP nonce needs dynamic rendering

export default function Forbidden() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-600"><ShieldAlert className="h-7 w-7" /></div>
        <h1 className="text-xl font-semibold text-slate-900">Access denied</h1>
        <p className="mt-2 text-sm text-slate-500">You do not have permission to open this page. Ask an administrator to enable it for your account.</p>
        <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center rounded-lg bg-indigo-700 px-4 text-sm font-medium text-white hover:bg-indigo-800">Back to dashboard</Link>
      </div>
    </main>
  );
}
