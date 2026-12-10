"use client";
import "@/lib/zod-config";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

const schema = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(1, "Password is required") });
type V = z.infer<typeof schema>;
const retryText = (h: string | null) => { const s = Number(h); return s > 90 ? `${Math.ceil(s / 60)} minutes` : "a minute"; };

export function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<V>({ resolver: zodResolver(schema) });

  async function onSubmit(v: V) {
    setError("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(v) });
      if (!res.ok) {
        const msg = (await res.json().catch(() => null))?.error;
        setError(res.status === 429 ? `${msg ?? "Too many attempts."} Please wait ${retryText(res.headers.get("retry-after"))} and try again.` : msg ?? "Sign-in failed");
        return;
      }
      const next = sp.get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
      router.refresh();
    } catch {
      setError("Invalid email or password");
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <Field label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="username" placeholder="you@company.com" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <div className="relative">
          <Input type={show ? "text" : "password"} autoComplete="current-password" className="pr-10" aria-invalid={!!errors.password} {...register("password")} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>
      <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>Sign in</Button>
    </form>
  );
}
