"use client";
import "@/lib/zod-config";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";
import { CustomerFields, toCustomerPayload, type CustomerFormValues } from "@/components/crm/customer-fields";
import { useFetch } from "@/components/crm/use-fetch";
import { api, act } from "@/lib/api-client";

const schema = z.object({
  name: z.string().trim().min(2, "Enter the customer name"),
  email: z.string().trim().email("Enter a valid email"),
  phone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, "Enter a valid mobile number"),
  address: z.string().trim().min(5, "Enter the residential address"),
  salaryDate: z.string().optional().refine((v) => !v || (Number(v) >= 1 && Number(v) <= 31), "Enter 1–31"),
  loanRequirement: z.string().trim().refine((v) => /^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")) && Number(v.replace(/,/g, "")) > 0, "Enter the requested loan amount"),
  monthlySalary: z.string().trim().refine((v) => /^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")) && Number(v.replace(/,/g, "")) > 0, "Enter the monthly salary"),
  assignedAgentId: z.string().optional(),
  remarks: z.string().max(2000).optional(),
});
type V = z.infer<typeof schema>;

export function NewInquiryForm({ canAssign }: { canAssign: boolean }) {
  const router = useRouter();
  const agents = useFetch<{ items: { uid: string; name: string }[] }>(canAssign ? "/api/directory" : null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<V>({ resolver: zodResolver(schema) });

  async function onSubmit(v: V) {
    let id = "";
    const ok = await act(async () => {
      const r = await api<{ id: string }>("/api/inquiries", {
        method: "POST",
        json: { customer: toCustomerPayload(v as CustomerFormValues), loanRequirement: v.loanRequirement.replace(/,/g, ""), monthlySalary: v.monthlySalary.replace(/,/g, ""), assignedAgentId: v.assignedAgentId || undefined, remarks: v.remarks ?? "" },
      });
      id = r.id;
    }, "Inquiry created");
    if (ok) router.push(`/inquiries/${id}`);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <Card><CardHeader title="Customer information" /><CardBody><CustomerFields register={register as never} errors={errors as never} /></CardBody></Card>
      <Card>
        <CardHeader title="Inquiry details" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Loan requirement (₹) *" error={errors.loanRequirement?.message} hint="Requested loan amount"><Input inputMode="decimal" aria-invalid={!!errors.loanRequirement} {...register("loanRequirement")} /></Field>
          <Field label="Monthly salary (₹) *" error={errors.monthlySalary?.message}><Input inputMode="decimal" aria-invalid={!!errors.monthlySalary} {...register("monthlySalary")} /></Field>
          {canAssign && (
            <Field label="Assigned agent" hint="Leave blank to assign to yourself">
              <Select {...register("assignedAgentId")}><option value="">— Me / unassigned —</option>{agents.data?.items.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}</Select>
            </Field>
          )}
          <Field label="Remarks" className="sm:col-span-2"><Textarea rows={3} {...register("remarks")} /></Field>
        </CardBody>
      </Card>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={isSubmitting}>Create inquiry</Button>
      </div>
    </form>
  );
}
