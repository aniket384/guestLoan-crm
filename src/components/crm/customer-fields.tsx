"use client";
import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { Field } from "@/components/ui/label";
import { Input, Select, Textarea } from "@/components/ui/input";

export type CustomerFormValues = {
  name: string; email: string; phone: string; address: string; officeAddress?: string; pan?: string;
  residenceType?: "Owned" | "Rented" | ""; salaryDate?: string;
};

/** The inquiry form no longer collects PAN, office address or residence type: pass kyc to show them (KYC card). */
export function CustomerFields({ register, errors, panPlaceholder, kyc = false }: { register: UseFormRegister<CustomerFormValues>; errors: FieldErrors<CustomerFormValues>; panPlaceholder?: string; kyc?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Customer name *" error={errors.name?.message}><Input autoComplete="off" aria-invalid={!!errors.name} {...register("name")} /></Field>
      <Field label="Contact / mobile number *" error={errors.phone?.message}><Input inputMode="tel" aria-invalid={!!errors.phone} {...register("phone")} /></Field>
      <Field label="Email *" error={errors.email?.message}><Input type="email" aria-invalid={!!errors.email} {...register("email")} /></Field>
      {kyc && <Field label="PAN" error={errors.pan?.message} hint="10 characters, e.g. ABCDE1234F"><Input maxLength={10} className="uppercase" placeholder={panPlaceholder} aria-invalid={!!errors.pan} {...register("pan")} /></Field>}
      <Field label="Residential address *" error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} aria-invalid={!!errors.address} {...register("address")} /></Field>
      {kyc && <Field label="Office address" error={errors.officeAddress?.message} className="sm:col-span-2"><Textarea rows={2} {...register("officeAddress")} /></Field>}
      {kyc && (
        <Field label="Residence type" hint="Decides electricity bill vs rent agreement">
          <Select {...register("residenceType")}><option value="">Not set</option><option value="Owned">Owned</option><option value="Rented">Rented</option></Select>
        </Field>
      )}
      <Field label="Salary date (day of month)" error={errors.salaryDate?.message}><Input type="number" min={1} max={31} inputMode="numeric" {...register("salaryDate")} /></Field>
    </div>
  );
}

export function toCustomerPayload(v: CustomerFormValues, partial = false) {
  const out: Record<string, unknown> = { name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim(), address: v.address.trim() };
  if (v.officeAddress !== undefined) out.officeAddress = v.officeAddress.trim();
  if (v.pan?.trim()) out.pan = v.pan.trim().toUpperCase();
  if (v.residenceType) out.residenceType = v.residenceType;
  if (v.salaryDate) out.salaryDate = Number(v.salaryDate);
  else if (!partial) out.salaryDate = null;
  return out;
}
