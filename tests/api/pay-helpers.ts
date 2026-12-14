import { expect } from "vitest";
import type { Client } from "./helpers";

type PayBody = { emiId: string; amount: string; collectedDate: string; platform: string; paymentMode: string; transactionId?: string; remarks?: string };

/** Payments are PENDING_VERIFICATION until an authorised user verifies them. This records then verifies (as `verifier`). */
export async function payAndVerify(recorder: Client, verifier: Client, body: PayBody) {
  const r = await recorder.post("/api/collections", body);
  if (r.status !== 200) return r;
  const v = await verifier.post(`/api/payments/${r.data.id}/verify`);
  expect(v.status, JSON.stringify(v.data)).toBe(200);
  return r;
}
