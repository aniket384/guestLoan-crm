import "@/lib/zod-config";
import { z } from "zod";
import { VISIT_TYPES } from "@/lib/constants";

const isoDateTime = z.string().trim().refine((s) => /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s)), "Use an ISO date-time");

export const visitAssignSchema = z.object({
  inquiryId: z.string().min(1),
  agentId: z.string().min(1),
  scheduledFor: isoDateTime.nullable().optional(),
  remarks: z.string().trim().max(1000).optional().default(""),
});

/** What the browser may send for a location. GPS needs both coordinates; manual needs an address. */
const locationInput = z.object({
  latitude: z.number().finite().min(-90, "Latitude must be between -90 and 90").max(90, "Latitude must be between -90 and 90").nullable().optional(),
  longitude: z.number().finite().min(-180, "Longitude must be between -180 and 180").max(180, "Longitude must be between -180 and 180").nullable().optional(),
  accuracyM: z.number().finite().min(0).max(100000).nullable().optional(),
  address: z.string().trim().max(500).optional(),
});
export type LocationInput = z.input<typeof locationInput>;

export type VisitLocation = { latitude: number | null; longitude: number | null; accuracyM: number | null; address: string; source: "gps" | "manual" };

/** Pure: validates and normalises a location. Returns an error string instead of throwing so it is easy to unit test. */
export function normalizeLocation(l: LocationInput | null | undefined): { ok: true; value: VisitLocation } | { ok: false; error: string } {
  if (!l) return { ok: false, error: "Location is required" };
  const hasLat = typeof l.latitude === "number";
  const hasLng = typeof l.longitude === "number";
  if (hasLat !== hasLng) return { ok: false, error: "Latitude and longitude must be provided together" };
  const address = (l.address ?? "").trim();
  if (hasLat && hasLng) {
    return { ok: true, value: { latitude: l.latitude as number, longitude: l.longitude as number, accuracyM: l.accuracyM ?? null, address, source: "gps" } };
  }
  if (address.length < 5) return { ok: false, error: "Enter the visit address (at least 5 characters) or share your GPS location" };
  return { ok: true, value: { latitude: null, longitude: null, accuracyM: null, address, source: "manual" } };
}

export const visitRecordSchema = z
  .object({
    visitAt: isoDateTime.optional(),
    status: z.enum(["VISITED", "NOT_AVAILABLE"]),
    visitType: z.enum(VISIT_TYPES).nullable().optional(),
    remarks: z.string().trim().max(2000).optional().default(""),
    location: locationInput.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.location) {
      const n = normalizeLocation(v.location);
      if (!n.ok) ctx.addIssue({ code: "custom", path: ["location"], message: n.error });
    }
    if (v.status === "VISITED") {
      if (!v.visitType) ctx.addIssue({ code: "custom", path: ["visitType"], message: "Select Home or Office" });
      if (!v.location) ctx.addIssue({ code: "custom", path: ["location"], message: "Location is required for a completed visit" });
    }
  });

export const visitPatchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), reason: z.string().trim().min(3, "Give a reason").max(500) }),
  z.object({ action: z.literal("reassign"), agentId: z.string().min(1), scheduledFor: isoDateTime.nullable().optional() }),
]);

export const MAX_VISIT_PHOTOS = 5;
