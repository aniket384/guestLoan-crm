/** Field visit management: assignment, recording, private photos, scoping and authorization. */
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BASE, Client, uniq } from "./helpers";

const admin = new Client();
const agentA = new Client();
const agentB = new Client();
const noPerm = new Client();
const anon = new Client();
const sfx = uniq();
let uidA = "", uidB = "", uidInactive = "", adminUid = "";
let inqA = "", inqB = "";
const customer = (n: string) => ({ name: `Visit ${n} ${sfx}`, email: `visit_${n}_${sfx}@mail.com`, phone: "9000022222", address: "12 Garden Road, Pune", pan: "VISIT1234V", residenceType: "Owned" as const, officeAddress: "Office Park, Pune", salaryDate: 5 });

/** Tolerant to optional new inquiry fields (loan requirement / salary) added elsewhere. */
async function mkInquiry(c: Client, n: string) {
  const variants: Record<string, unknown>[] = [
    { customer: customer(n), remarks: "visit test" },
    { customer: customer(n), remarks: "visit test", loanRequirement: "500000", monthlySalary: "50000" },
    { customer: { ...customer(n), loanRequirement: "500000", monthlySalary: "50000" }, remarks: "visit test" },
  ];
  for (const v of variants) {
    const r = await c.post("/api/inquiries", v);
    if (r.status === 200) return r.data.id as string;
  }
  throw new Error("could not create inquiry");
}
const mkAgent = async (key: string, permissions: string[]) => {
  const r = await admin.post("/api/agents", { name: `Visit Agent ${key} ${sfx}`, email: `visit_${key}_${sfx}@test.com`, password: "AgentPass123", permissions });
  expect(r.status).toBe(200);
  return r.data.uid as string;
};
const jpeg = (size = 600) => { const b = new Uint8Array(size).fill(7); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const png = () => { const b = new Uint8Array(64).fill(1); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
const upload = (c: Client, id: string, bytes: Uint8Array, type = "image/jpeg", name = "house.jpg") => {
  const fd = new FormData();
  fd.append("file", new File([bytes as BlobPart], name, { type }));
  return c.req("POST", `/api/visits/${id}/photos`, undefined, fd);
};
const assign = async (inquiryId: string, agentId: string, extra: object = {}) => {
  const r = await admin.post("/api/visits", { inquiryId, agentId, ...extra });
  expect(r.status).toBe(200);
  return r.data.id as string;
};
const gps = { latitude: 18.5204, longitude: 73.8567, accuracyM: 12, address: "Near the temple" };

beforeAll(async () => {
  expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200);
  adminUid = (await admin.get("/api/auth/me")).data.uid;
  const base = ["inquiry.view", "inquiry.create"];
  uidA = await mkAgent("a", [...base, "visits.view", "visits.record", "calls.view", "calls.manage"]);
  uidB = await mkAgent("b", [...base, "visits.view", "visits.record"]);
  await mkAgent("c", ["inquiry.view"]);
  uidInactive = await mkAgent("x", [...base, "visits.view"]);
  expect((await admin.patch(`/api/agents/${uidInactive}`, { active: false })).status).toBe(200);
  expect((await agentA.login(`visit_a_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await agentB.login(`visit_b_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  expect((await noPerm.login(`visit_c_${sfx}@test.com`, "AgentPass123")).status).toBe(200);
  inqA = await mkInquiry(agentA, "a");
  inqB = await mkInquiry(agentB, "b");
});

describe("authentication and permissions on every endpoint", () => {
  it("anonymous callers get 401", async () => {
    const id = "x";
    const reqs = [
      anon.get("/api/visits"), anon.post("/api/visits", {}), anon.get(`/api/visits/${id}`), anon.patch(`/api/visits/${id}`, {}),
      anon.post(`/api/visits/${id}/record`, {}), anon.req("POST", `/api/visits/${id}/photos`, undefined, new FormData()), anon.get(`/api/visits/${id}/photos/0`),
    ];
    for (const r of await Promise.all(reqs)) expect(r.status).toBe(401);
  });
  it("an agent without visits permissions gets 403 everywhere", async () => {
    const id = await assign(inqA, uidA);
    const reqs = [
      noPerm.get("/api/visits"), noPerm.post("/api/visits", { inquiryId: inqA, agentId: uidA }), noPerm.get(`/api/visits/${id}`), noPerm.patch(`/api/visits/${id}`, { action: "cancel", reason: "nope" }),
      noPerm.post(`/api/visits/${id}/record`, {}), upload(noPerm, id, jpeg()), noPerm.get(`/api/visits/${id}/photos/0`),
    ];
    for (const r of await Promise.all(reqs)) expect(r.status).toBe(403);
  });
  it("visits.view alone cannot assign, cancel or record", async () => {
    const id = await assign(inqA, uidA);
    expect((await agentA.post("/api/visits", { inquiryId: inqA, agentId: uidA })).status).toBe(403);
    expect((await agentA.patch(`/api/visits/${id}`, { action: "cancel", reason: "not allowed" })).status).toBe(403);
  });
});

describe("assignment", () => {
  it("admin assigns a visit; it carries agent, customer and loan/inquiry number", async () => {
    const id = await assign(inqA, uidA, { scheduledFor: new Date(Date.now() + 86400000).toISOString() });
    const v = (await admin.get(`/api/visits/${id}`)).data;
    expect(v).toMatchObject({ status: "ASSIGNED", assignedAgentId: uidA, inquiryId: inqA, visitType: null, photoCount: 0 });
    expect(v.assignedAgentName).toContain("Visit Agent a");
    expect(v.customerName).toContain("Visit a");
    expect(v.loanNo).toMatch(/^(INQ|LN)-/);
    expect(v.customerId).toBeTruthy();
  });
  it("rejects inactive, non-agent and unknown agents", async () => {
    expect((await admin.post("/api/visits", { inquiryId: inqA, agentId: uidInactive })).status).toBe(400);
    expect((await admin.post("/api/visits", { inquiryId: inqA, agentId: adminUid })).status).toBe(400);
    expect((await admin.post("/api/visits", { inquiryId: inqA, agentId: "does-not-exist" })).status).toBe(400);
  });
  it("rejects unknown and archived inquiries, and bad bodies", async () => {
    expect((await admin.post("/api/visits", { inquiryId: "nope", agentId: uidA })).status).toBe(404);
    expect((await admin.post("/api/visits", { inquiryId: inqA })).status).toBe(400);
    expect((await admin.post("/api/visits", { inquiryId: inqA, agentId: uidA, scheduledFor: "not a date" })).status).toBe(400);
    const arch = await mkInquiry(agentA, "arch");
    expect((await admin.post(`/api/inquiries/${arch}/archive`)).status).toBe(200);
    expect((await admin.post("/api/visits", { inquiryId: arch, agentId: uidA })).status).toBe(400);
  });
});

describe("listing and scoping", () => {
  it("agents see only their own visits; admin sees all; filters work; paging meta present", async () => {
    const va = await assign(inqA, uidA);
    const vb = await assign(inqB, uidB);
    const a = (await agentA.get("/api/visits?limit=500")).data;
    const b = (await agentB.get("/api/visits?limit=500")).data;
    const all = (await admin.get("/api/visits?limit=500")).data;
    const ids = (r: { items: { id: string }[] }) => r.items.map((x) => x.id);
    expect(ids(a)).toContain(va);
    expect(ids(a)).not.toContain(vb);
    expect(ids(b)).toContain(vb);
    expect(ids(b)).not.toContain(va);
    expect(ids(all)).toEqual(expect.arrayContaining([va, vb]));
    expect(a.meta).toMatchObject({ limit: 500, offset: 0, incomplete: false });
    expect(a.items.every((v: { assignedAgentId: string }) => v.assignedAgentId === uidA)).toBe(true);
    // an agent passing someone else's agentId is still scoped to self
    expect(ids((await agentA.get(`/api/visits?agentId=${uidB}&limit=500`)).data)).not.toContain(vb);
    expect(ids((await admin.get(`/api/visits?agentId=${uidB}&limit=500`)).data)).toContain(vb);
    expect(ids((await admin.get(`/api/visits?inquiryId=${inqB}&limit=500`)).data)).toEqual(expect.arrayContaining([vb]));
    expect((await admin.get(`/api/visits?inquiryId=${inqB}&limit=500`)).data.items.every((v: { inquiryId: string }) => v.inquiryId === inqB)).toBe(true);
    expect((await admin.get("/api/visits?status=BOGUS")).status).toBe(400);
    expect((await admin.get("/api/visits?status=VISITED&limit=500")).data.items.every((v: { status: string }) => v.status === "VISITED")).toBe(true);
    expect((await admin.get("/api/visits?from=2999-01-01")).data.items).toHaveLength(0);
    expect((await admin.get("/api/visits?from=bad")).status).toBe(400);
    expect((await agentB.get(`/api/visits/${va}`)).status).toBe(404);
  });
  it("responses never expose storage paths", async () => {
    const id = await assign(inqA, uidA);
    expect((await upload(agentA, id, jpeg())).status).toBe(200);
    const raw = JSON.stringify([(await admin.get(`/api/visits/${id}`)).data, (await admin.get("/api/visits?limit=500")).data]);
    expect(raw).not.toMatch(/visit-photos|photoPaths|photoMeta|storage\.googleapis|firebasestorage|token=|"path"/);
  });
});

describe("recording a visit", () => {
  it("GPS location: stores coordinates, address, visit type and agent", async () => {
    const id = await assign(inqA, uidA);
    const r = await agentA.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", remarks: "met the customer", location: gps });
    expect(r.status).toBe(200);
    const v = (await agentA.get(`/api/visits/${id}`)).data;
    expect(v).toMatchObject({ status: "VISITED", visitType: "Home", remarks: "met the customer", assignedAgentId: uidA });
    expect(v.location).toMatchObject({ latitude: 18.5204, longitude: 73.8567, accuracyM: 12, address: "Near the temple", source: "gps" });
    expect(v.visitAt).toBeTruthy();
  });
  it("manual address works when GPS permission is not available", async () => {
    const id = await assign(inqA, uidA);
    expect((await agentA.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Office", location: { address: "Tower 2, BKC, Mumbai" } })).status).toBe(200);
    const v = (await admin.get(`/api/visits/${id}`)).data;
    expect(v.location).toMatchObject({ latitude: null, longitude: null, address: "Tower 2, BKC, Mumbai", source: "manual" });
    expect(v.visitType).toBe("Office");
  });
  it("validates coordinates, type and location", async () => {
    const id = await assign(inqA, uidA);
    const rec = (b: object) => agentA.post(`/api/visits/${id}/record`, b);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { latitude: 91, longitude: 10 } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { latitude: -91, longitude: 10 } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { latitude: 10, longitude: 181 } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { latitude: 10, longitude: -181 } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { latitude: 10 } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: { address: "abc" } })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: {} })).status).toBe(400);
    expect((await rec({ status: "VISITED", location: gps })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Garden", location: gps })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home" })).status).toBe(400);
    expect((await rec({ status: "ASSIGNED", visitType: "Home", location: gps })).status).toBe(400);
    expect((await rec({ status: "VISITED", visitType: "Home", location: gps, visitAt: new Date(Date.now() + 3 * 3600_000).toISOString() })).status).toBe(400);
    expect((await admin.get(`/api/visits/${id}`)).data.status).toBe("ASSIGNED");
  });
  it("NOT_AVAILABLE needs no location and can be retried; VISITED is final", async () => {
    const id = await assign(inqA, uidA);
    expect((await agentA.post(`/api/visits/${id}/record`, { status: "NOT_AVAILABLE", remarks: "door locked" })).status).toBe(200);
    expect((await admin.get(`/api/visits/${id}`)).data.status).toBe("NOT_AVAILABLE");
    expect((await agentA.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", location: gps })).status).toBe(200);
    expect((await agentA.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", location: gps })).status).toBe(409);
  });
  it("only the assigned agent or an admin can record", async () => {
    const id = await assign(inqA, uidA);
    expect((await agentB.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", location: gps })).status).toBe(404);
    expect((await admin.get(`/api/visits/${id}`)).data.status).toBe("ASSIGNED");
    expect((await admin.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", location: gps })).status).toBe(200);
    expect((await admin.post("/api/visits/missing/record", { status: "NOT_AVAILABLE" })).status).toBe(404);
  });
});

describe("photos (private storage)", () => {
  it("accepts jpeg and png, serves bytes only through the authorised endpoint", async () => {
    const id = await assign(inqA, uidA);
    const bytes = jpeg(900);
    const up = await upload(agentA, id, bytes);
    expect(up.status).toBe(200);
    expect(JSON.stringify(up.data)).not.toMatch(/https?:|visit-photos/);
    expect((await upload(agentA, id, png(), "image/png", "person.png")).status).toBe(200);
    const v = (await admin.get(`/api/visits/${id}`)).data;
    expect(v.photoCount).toBe(2);
    expect(v.photos[0]).toMatchObject({ index: 0, name: "house.jpg", contentType: "image/jpeg" });
    const res = await fetch(`${BASE}/api/visits/${id}/photos/0`, { headers: { cookie: agentA.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect((await admin.get(`/api/visits/${id}/photos/1`)).res.headers.get("content-type")).toBe("image/png");
  });
  it("rejects wrong type, spoofed content, empty and oversized files", async () => {
    const id = await assign(inqA, uidA);
    expect((await upload(agentA, id, new TextEncoder().encode("<script>alert(1)</script>".repeat(10)), "image/jpeg", "x.jpg")).status).toBe(400); // type says jpeg, bytes do not
    expect((await upload(agentA, id, new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]), "application/pdf", "x.pdf")).status).toBe(400);
    expect((await upload(agentA, id, new Uint8Array(0), "image/jpeg", "empty.jpg")).status).toBe(400);
    expect((await upload(agentA, id, jpeg(10 * 1024 * 1024 + 1))).status).toBe(400);
    expect((await agentA.req("POST", `/api/visits/${id}/photos`, undefined, new FormData())).status).toBe(400);
    expect((await admin.get(`/api/visits/${id}`)).data.photoCount).toBe(0);
  });
  it("allows at most 5 photos per visit", async () => {
    const id = await assign(inqA, uidA);
    for (let i = 0; i < 5; i++) expect((await upload(agentA, id, jpeg(100 + i), "image/jpeg", `p${i}.jpg`)).status).toBe(200);
    expect((await upload(agentA, id, jpeg())).status).toBe(400);
    expect((await admin.get(`/api/visits/${id}`)).data.photoCount).toBe(5);
  });
  it("is scoped: other agents get 404, anonymous 401, bad index 404", async () => {
    const id = await assign(inqA, uidA);
    expect((await upload(agentA, id, jpeg())).status).toBe(200);
    expect((await agentB.get(`/api/visits/${id}/photos/0`)).status).toBe(404);
    expect((await upload(agentB, id, jpeg())).status).toBe(404);
    expect((await anon.get(`/api/visits/${id}/photos/0`)).status).toBe(401);
    expect((await agentA.get(`/api/visits/${id}/photos/7`)).status).toBe(404);
    expect((await agentA.get(`/api/visits/${id}/photos/abc`)).status).toBe(400);
    expect((await admin.get(`/api/visits/${id}/photos/0`)).status).toBe(200);
  });
});

describe("cancel and reassign", () => {
  it("admin cancels with a reason; cancelled visits are frozen", async () => {
    const id = await assign(inqA, uidA);
    expect((await admin.patch(`/api/visits/${id}`, { action: "cancel" })).status).toBe(400);
    expect((await admin.patch(`/api/visits/${id}`, { action: "cancel", reason: "ab" })).status).toBe(400);
    expect((await admin.patch(`/api/visits/${id}`, { action: "cancel", reason: "Customer moved away" })).status).toBe(200);
    expect((await admin.get(`/api/visits/${id}`)).data.status).toBe("CANCELLED");
    expect((await agentA.post(`/api/visits/${id}/record`, { status: "NOT_AVAILABLE" })).status).toBe(409);
    expect((await upload(agentA, id, jpeg())).status).toBe(409);
    expect((await admin.patch(`/api/visits/${id}`, { action: "cancel", reason: "again please" })).status).toBe(409);
  });
  it("reassigns to another active agent and changes who can see it; completed visits cannot change", async () => {
    const id = await assign(inqA, uidA);
    expect((await admin.patch(`/api/visits/${id}`, { action: "reassign", agentId: uidInactive })).status).toBe(400);
    expect((await admin.patch(`/api/visits/${id}`, { action: "reassign", agentId: uidB })).status).toBe(200);
    expect((await agentA.get(`/api/visits/${id}`)).status).toBe(404);
    expect((await agentB.get(`/api/visits/${id}`)).data.assignedAgentName).toContain("Visit Agent b");
    expect((await agentB.post(`/api/visits/${id}/record`, { status: "VISITED", visitType: "Home", location: gps })).status).toBe(200);
    expect((await admin.patch(`/api/visits/${id}`, { action: "reassign", agentId: uidA })).status).toBe(409);
    expect((await admin.patch(`/api/visits/${id}`, { action: "bogus" })).status).toBe(400);
  });
});
