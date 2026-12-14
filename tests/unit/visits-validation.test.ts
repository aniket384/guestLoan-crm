import { describe, expect, it } from "vitest";
import { normalizeLocation, visitAssignSchema, visitPatchSchema, visitRecordSchema } from "@/lib/validators/visits";
import { callCreateSchema, callPatchSchema, followUpState } from "@/lib/validators/calls";
import { matchesImageMagic } from "@/lib/services/uploads";

describe("normalizeLocation", () => {
  it("accepts GPS coordinates and marks the source", () => {
    expect(normalizeLocation({ latitude: 18.52, longitude: 73.85, accuracyM: 10 })).toEqual({ ok: true, value: { latitude: 18.52, longitude: 73.85, accuracyM: 10, address: "", source: "gps" } });
  });
  it("accepts a manual address when GPS is unavailable", () => {
    expect(normalizeLocation({ address: "  12 Garden Road, Pune " })).toEqual({ ok: true, value: { latitude: null, longitude: null, accuracyM: null, address: "12 Garden Road, Pune", source: "manual" } });
  });
  it("requires a location, both coordinates together, and a real address", () => {
    expect(normalizeLocation(null).ok).toBe(false);
    expect(normalizeLocation({ latitude: 10 }).ok).toBe(false);
    expect(normalizeLocation({ longitude: 10 }).ok).toBe(false);
    expect(normalizeLocation({}).ok).toBe(false);
    expect(normalizeLocation({ address: "abc" }).ok).toBe(false);
  });
  it("keeps zero coordinates (equator / meridian are valid)", () => {
    expect(normalizeLocation({ latitude: 0, longitude: 0 }).ok).toBe(true);
  });
});

describe("visit schemas", () => {
  const gps = { latitude: 10, longitude: 20 };
  it("record: coordinate ranges", () => {
    for (const bad of [{ latitude: 90.1, longitude: 0 }, { latitude: -90.1, longitude: 0 }, { latitude: 0, longitude: 180.1 }, { latitude: 0, longitude: -180.1 }, { latitude: Number.NaN, longitude: 0 }]) {
      expect(visitRecordSchema.safeParse({ status: "VISITED", visitType: "Home", location: bad }).success).toBe(false);
    }
    expect(visitRecordSchema.safeParse({ status: "VISITED", visitType: "Home", location: { latitude: 90, longitude: 180 } }).success).toBe(true);
  });
  it("record: VISITED needs visit type and location; NOT_AVAILABLE does not", () => {
    expect(visitRecordSchema.safeParse({ status: "VISITED", location: gps }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ status: "VISITED", visitType: "Home" }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ status: "VISITED", visitType: "Office", location: gps }).success).toBe(true);
    expect(visitRecordSchema.safeParse({ status: "NOT_AVAILABLE" }).success).toBe(true);
    expect(visitRecordSchema.safeParse({ status: "ASSIGNED" }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ status: "VISITED", visitType: "Cafe", location: gps }).success).toBe(false);
  });
  it("assign and patch schemas", () => {
    expect(visitAssignSchema.safeParse({ inquiryId: "i", agentId: "a" }).success).toBe(true);
    expect(visitAssignSchema.safeParse({ inquiryId: "i" }).success).toBe(false);
    expect(visitAssignSchema.safeParse({ inquiryId: "i", agentId: "a", scheduledFor: "soon" }).success).toBe(false);
    expect(visitPatchSchema.safeParse({ action: "cancel" }).success).toBe(false);
    expect(visitPatchSchema.safeParse({ action: "cancel", reason: "moved away" }).success).toBe(true);
    expect(visitPatchSchema.safeParse({ action: "reassign", agentId: "x" }).success).toBe(true);
    expect(visitPatchSchema.safeParse({ action: "delete" }).success).toBe(false);
  });
});

describe("call schemas", () => {
  it("create requires inquiry and status; dates are validated", () => {
    expect(callCreateSchema.safeParse({ inquiryId: "i", callStatus: "Connected" }).success).toBe(true);
    expect(callCreateSchema.safeParse({ inquiryId: "i" }).success).toBe(false);
    expect(callCreateSchema.safeParse({ inquiryId: "i", callStatus: "Connected", followUpDate: "2030-02-30" }).success).toBe(false);
    expect(callCreateSchema.safeParse({ inquiryId: "i", callStatus: "Connected", followUpDate: "2030-02-20" }).success).toBe(true);
    expect(callCreateSchema.safeParse({ inquiryId: "i", callStatus: "Connected", callAt: "garbage" }).success).toBe(false);
  });
  it("patch accepts only follow-up date and remarks, and something must change", () => {
    expect(callPatchSchema.safeParse({}).success).toBe(false);
    expect(callPatchSchema.safeParse({ callStatus: "Busy" }).success).toBe(false);
    expect(callPatchSchema.safeParse({ followUpDate: null }).success).toBe(true);
    expect(callPatchSchema.safeParse({ remarks: "x" }).success).toBe(true);
  });
  it("followUpState classifies against today", () => {
    expect(followUpState("2030-01-01", "2030-01-02")).toBe("overdue");
    expect(followUpState("2030-01-02", "2030-01-02")).toBe("due");
    expect(followUpState("2030-01-03", "2030-01-02")).toBe("upcoming");
    expect(followUpState(null, "2030-01-02")).toBeNull();
  });
});

describe("image magic bytes", () => {
  const b = (...x: number[]) => Uint8Array.from(x);
  it("matches real signatures only", () => {
    expect(matchesImageMagic("image/jpeg", b(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(matchesImageMagic("image/png", b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(true);
    expect(matchesImageMagic("image/webp", b(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe(true);
    expect(matchesImageMagic("image/jpeg", b(0x89, 0x50, 0x4e, 0x47))).toBe(false);
    expect(matchesImageMagic("application/pdf", b(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe(false);
    expect(matchesImageMagic("image/gif", b(0x47, 0x49, 0x46))).toBe(false);
  });
});
