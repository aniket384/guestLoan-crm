import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";
import { Logo } from "@/components/layout/logo";
import { ShieldCheck, FileCheck2, HandCoins } from "lucide-react";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSessionUser()) redirect("/dashboard");
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-2.5 text-lg font-semibold"><Logo name="" compact /> Rakshitdhan Micro Finance</div>
        <div>
          <h2 className="max-w-md text-3xl font-semibold leading-tight">Every inquiry, document and collection in one place.</h2>
          <ul className="mt-8 space-y-4 text-sm text-indigo-100">
            <li className="flex items-center gap-3"><FileCheck2 className="h-5 w-5 text-indigo-300" /> Track inquiries and verify documents end to end</li>
            <li className="flex items-center gap-3"><HandCoins className="h-5 w-5 text-indigo-300" /> EMI reminders, overdue tracking and collections</li>
            <li className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 text-indigo-300" /> Role-based access with audited activity</li>
          </ul>
        </div>
        <p className="text-xs text-indigo-300">Authorized personnel only. Activity is logged.</p>
      </section>
      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo name="Rakshitdhan Micro Finance" /></div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to your account to continue.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
