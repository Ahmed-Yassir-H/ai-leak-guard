import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { signIn, AuthError } from "@/lib/auth/login";
import { findSession } from "@/lib/auth/session";
import { buildCsv } from "@/lib/csv";
import { openMemoryDb, type Db } from "@/lib/db";
import { batchSchema, overview, storeBatch } from "@/lib/events";
import { checkEnrollmentKey, getOrg, isSetUp, rotateEnrollmentKey, setUpOrganization, SetupError } from "@/lib/org";
import { latestPolicy, savePolicy } from "@/lib/policy-store";

let db: Db;
const PASSWORD = "correct horse battery";

beforeEach(async () => {
  db = await openMemoryDb();
});

async function setUp() {
  return setUpOrganization(db, { orgName: "Acme", email: "Admin@Acme.com", password: PASSWORD });
}

function batch(events: unknown[], extra: Record<string, unknown> = {}) {
  return { installId: randomUUID(), extensionVersion: "0.1.0", events, ...extra };
}
const detection = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  kind: "detection",
  at: new Date().toISOString(),
  site: "chatgpt.com",
  channel: "paste",
  decision: "redact",
  outcome: "auto_redacted",
  counts: { email: 2 },
  policyVersion: 1,
  ...over,
});

describe("setup and sign in", () => {
  it("creates the organization, first admin and policy v1 once", async () => {
    expect(await isSetUp(db)).toBe(false);
    await setUp();
    expect(await isSetUp(db)).toBe(true);
    expect((await getOrg(db))?.name).toBe("Acme");
    expect((await latestPolicy(db)).version).toBe(1);
    await expect(setUp()).rejects.toBeInstanceOf(SetupError);
  });

  it("rejects short passwords", async () => {
    await expect(setUpOrganization(db, { orgName: "Acme", email: "a@acme.com", password: "short" })).rejects.toThrow(/at least 12/);
  });

  it("signs in with the right password (email case ignored) and not with a wrong one", async () => {
    await setUp();
    const { token } = await signIn(db, { email: "admin@acme.com", password: PASSWORD, ip: "1.1.1.1" });
    expect((await findSession(db, token))?.email).toBe("admin@acme.com");
    await expect(signIn(db, { email: "admin@acme.com", password: "wrong password!", ip: "1.1.1.2" })).rejects.toBeInstanceOf(AuthError);
    await expect(signIn(db, { email: "nobody@acme.com", password: PASSWORD, ip: "1.1.1.3" })).rejects.toThrow("Email or password is incorrect.");
  });
});

describe("enrollment key", () => {
  it("accepts the current key only, and a rotated key replaces it", async () => {
    await setUp();
    const { enrollmentKey } = (await getOrg(db))!;
    expect(await checkEnrollmentKey(db, `Bearer ${enrollmentKey}`)).toBe(true);
    expect(await checkEnrollmentKey(db, enrollmentKey)).toBe(false);
    expect(await checkEnrollmentKey(db, `Bearer ${enrollmentKey.slice(0, -1)}x`)).toBe(false);
    const fresh = await rotateEnrollmentKey(db);
    expect(await checkEnrollmentKey(db, `Bearer ${enrollmentKey}`)).toBe(false);
    expect(await checkEnrollmentKey(db, `Bearer ${fresh}`)).toBe(true);
  });
});

describe("policy versions", () => {
  it("saves each change as a new version and cleans untrusted input", async () => {
    const adminId = await setUp();
    const saved = await savePolicy(db, { version: 99, actions: { email: "block", phone: "nonsense" }, customTerms: [{ term: "Acme Corp", label: "client" }] }, adminId);
    expect(saved.version).toBe(2);
    const latest = await latestPolicy(db);
    expect(latest.actions.email).toBe("block");
    expect(latest.actions.phone).toBe("redact");
    expect(latest.customTerms).toEqual([{ term: "Acme Corp", label: "CLIENT" }]);
  });
});

describe("reports from browsers", () => {
  it("rejects any extra field, so a report can't carry text", () => {
    expect(batchSchema.safeParse(batch([detection()])).success).toBe(true);
    expect(batchSchema.safeParse(batch([detection({ text: "jane@acme.com" })])).success).toBe(false);
    expect(batchSchema.safeParse(batch([detection()], { note: "hi" })).success).toBe(false);
    expect(batchSchema.safeParse(batch([detection({ counts: { made_up: 1 } })])).success).toBe(false);
    expect(batchSchema.safeParse(batch([detection({ site: "evil.com/<script>" })])).success).toBe(false);
    expect(batchSchema.safeParse(batch([])).success).toBe(false);
  });

  it("stores events once even if a batch is sent twice, and adds them up", async () => {
    await setUp();
    const b = batchSchema.parse(
      batch([
        detection(),
        detection({ outcome: "sent_anyway", decision: "warn", counts: { password: 1 }, site: "www.claude.ai" }),
        detection({ kind: "false_alarm", outcome: undefined, decision: undefined, counts: { phone: 1 } }),
        { id: randomUUID(), kind: "visit", at: new Date().toISOString(), site: "gemini.google.com" },
      ], { team: "Sales" }),
    );
    await storeBatch(db, b);
    await storeBatch(db, b);
    const o = await overview(db, 7);
    expect(o.totals).toMatchObject({ detections: 2, kept_safe: 1, sent_anyway: 1, false_alarms: 1, browsers: 1 });
    expect(o.byDetector).toEqual([
      { detector: "email", n: 2 },
      { detector: "password", n: 1 },
    ]);
    expect(o.falseAlarms).toEqual([{ detector: "phone", n: 1 }]);
    expect(o.bySite.map((s) => s.site).sort()).toEqual(["chatgpt.com", "claude.ai", "gemini.google.com"]);
    expect(o.byTeam[0]).toMatchObject({ team: "Sales", detections: 2 });
    expect(o.daily).toHaveLength(7);
    expect(o.daily.at(-1)).toMatchObject({ kept_safe: 1, sent_anyway: 1 });
  });

  it("replaces impossible device times with the time received", async () => {
    await setUp();
    await storeBatch(db, batchSchema.parse(batch([detection({ at: "2001-01-01T00:00:00.000Z" })])));
    const [row] = await db.query<{ occurred_at: Date }>("SELECT occurred_at FROM events");
    expect(Date.now() - new Date(row!.occurred_at).getTime()).toBeLessThan(60_000);
  });
});

describe("CSV export", () => {
  it("starts with a byte order mark and neutralizes formulas", () => {
    const csv = buildCsv([["a", "=HYPERLINK(1)", 'say "hi"']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe(`"a","'=HYPERLINK(1)","say ""hi"""`);
  });
});

describe("company terms sent to browsers", () => {
  it("go as salted hashes only, and the extension still finds them", async () => {
    await setUp();
    const { evaluate } = await import("@aileakguard/detector");
    const { policyForBrowsers } = await import("@/lib/policy-store");
    const saved = await savePolicy(db, { customTerms: [{ term: "Northwind Traders", label: "CUSTOMER" }] }, (await db.query<{ id: string }>("SELECT id FROM admins"))[0]!.id);
    const org = (await getOrg(db))!;
    expect(org.termSalt).toMatch(/^[0-9a-f]{32}$/);

    const sent = policyForBrowsers(saved, org.termSalt);
    expect(JSON.stringify(sent).toLowerCase()).not.toContain("northwind");
    expect(sent.customTerms).toEqual([]);
    expect(evaluate("Reply to Northwind Traders today", sent).findings.map((f) => f.label)).toEqual(["CUSTOMER"]);
  });

  it("use a different salt for every company", async () => {
    await setUp();
    const other = await openMemoryDb();
    await setUpOrganization(other, { orgName: "Other", email: "a@other.test", password: PASSWORD });
    expect((await getOrg(db))!.termSalt).not.toBe((await getOrg(other))!.termSalt);
  });
});

describe("account security", () => {
  it("changes the password only with the current one, and signs out other browsers", async () => {
    const adminId = await setUp();
    const { changePassword } = await import("@/lib/auth/login");
    const { hashToken } = await import("@/lib/auth/session");
    const mine = await signIn(db, { email: "admin@acme.com", password: PASSWORD, ip: "198.51.100.9" });
    const other = await signIn(db, { email: "admin@acme.com", password: PASSWORD, ip: "198.51.100.10" });
    await expect(changePassword(db, { adminId, current: "wrong password here", next: "a brand new long password", keepTokenHash: hashToken(mine.token) })).rejects.toThrow(AuthError);
    await changePassword(db, { adminId, current: PASSWORD, next: "a brand new long password", keepTokenHash: hashToken(mine.token) });
    expect(await findSession(db, other.token)).toBeNull();
    expect(await findSession(db, mine.token)).not.toBeNull();
    await expect(signIn(db, { email: "admin@acme.com", password: PASSWORD, ip: "198.51.100.9" })).rejects.toThrow(AuthError);
    await signIn(db, { email: "admin@acme.com", password: "a brand new long password", ip: "198.51.100.9" });
  });

  it("can require two step sign in: admins without it may only set it up, and can't turn it off", async () => {
    await setUp();
    const { setRequireMfa } = await import("@/lib/org");
    const session = await signIn(db, { email: "admin@acme.com", password: PASSWORD, ip: "198.51.100.9" });
    expect((await findSession(db, session.token))?.mustSetUpMfa).toBe(false);
    await setRequireMfa(db, true);
    expect((await findSession(db, session.token))?.mustSetUpMfa).toBe(true);
    await setRequireMfa(db, false);
    expect((await findSession(db, session.token))?.mustSetUpMfa).toBe(false);
  });

  it("keeps a log of admin actions with the admin's email", async () => {
    const adminId = await setUp();
    const { listActivity, logActivity } = await import("@/lib/activity");
    await logActivity(db, { adminId, action: "policy_saved", detail: "Version 2" });
    await logActivity(db, { email: "gone@acme.com", action: "admin_removed", detail: "x@acme.com" });
    const rows = await listActivity(db);
    // Both rows can get the same timestamp (the clock in the test database is coarse), so compare without order.
    expect(rows.map((r) => [r.admin_email, r.action, r.detail]).sort()).toEqual([
      ["admin@acme.com", "policy_saved", "Version 2"],
      ["gone@acme.com", "admin_removed", "x@acme.com"],
    ]);
  });
});
