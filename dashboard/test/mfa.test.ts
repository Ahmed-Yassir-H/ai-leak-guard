import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AdminError, acceptInvite, createInvite, findInvite, listAdmins, removeAdmin } from "@/lib/admins";
import { AuthError, codeStep, confirmMfaSetup, disableMfa, signIn, startMfaSetup } from "@/lib/auth/login";
import { codeForStep, currentStep, decryptSecret, isRecoveryCodeShape } from "@/lib/auth/mfa";
import { findSession, hashToken } from "@/lib/auth/session";
import { signDeviceToken, verifyDeviceToken } from "@/lib/auth/trusted-device";
import { openMemoryDb, type Db } from "@/lib/db";
import { setUpOrganization } from "@/lib/org";

const PASSWORD = "correct horse battery";
let db: Db;
let adminId: string;

beforeAll(() => {
  process.env.MFA_ENCRYPTION_KEY = "test-key-for-mfa-tests-only-0123456789"; // 32+ characters
});

beforeEach(async () => {
  db = await openMemoryDb();
  adminId = await setUpOrganization(db, { orgName: "Acme", email: "admin@acme.test", password: PASSWORD });
});

/** The code an authenticator app would show right now for this admin. */
async function appCode(id = adminId, stepOffset = 0) {
  const [row] = await db.query<{ mfa_secret_enc: string }>("SELECT mfa_secret_enc FROM admins WHERE id = $1", [id]);
  return codeForStep(decryptSecret(row!.mfa_secret_enc), currentStep() + stepOffset);
}

/** Signs in, turns two step on, and returns the session token and recovery codes. */
async function turnOnMfa() {
  const session = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
  await startMfaSetup(db, adminId);
  const { recoveryCodes } = await confirmMfaSetup(db, { adminId, code: await appCode(), keepTokenHash: hashToken(session.token) });
  return { session, recoveryCodes };
}

describe("authenticator codes", () => {
  it("match the RFC 6238 test vector", () => {
    // Secret "12345678901234567890", time 59 s: the 8 digit code is 94287082, so 6 digits give 287082.
    expect(codeForStep(Buffer.from("12345678901234567890"), 1)).toBe("287082");
  });
});

describe("two step sign in", () => {
  it("is off by default: the password opens a full session", async () => {
    const s = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    expect(s.needsCode).toBe(false);
    expect((await findSession(db, s.token))?.awaitingMfa).toBe(false);
  });

  it("turns on with a code from the app, gives 10 recovery codes, and signs out other browsers", async () => {
    const other = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.2" });
    const { session, recoveryCodes } = await turnOnMfa();
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes.every(isRecoveryCodeShape)).toBe(true);
    expect(await findSession(db, other.token)).toBeNull(); // signed out
    expect(await findSession(db, session.token)).not.toBeNull(); // this browser stays in
  });

  it("then asks for a code: the password alone opens a waiting session that opens nothing", async () => {
    await turnOnMfa();
    const s = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    expect(s.needsCode).toBe(true);
    expect((await findSession(db, s.token))?.awaitingMfa).toBe(true);

    // The setup used this step's code, so the app's next code is the first one that works.
    const full = await codeStep(db, { pendingToken: s.token, code: await appCode(adminId, 1) });
    expect(full.token).not.toBe(s.token); // a new token after the code
    expect(await findSession(db, s.token)).toBeNull(); // the waiting session is gone
    expect((await findSession(db, full.token))?.awaitingMfa).toBe(false);
  });

  it("never accepts the same code twice", async () => {
    await turnOnMfa();
    const code = await appCode(adminId, 1); // the next step's code, not yet used
    const a = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    await codeStep(db, { pendingToken: a.token, code });
    const b = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    await expect(codeStep(db, { pendingToken: b.token, code })).rejects.toThrow(AuthError);
  });

  it("accepts each recovery code once", async () => {
    const { recoveryCodes } = await turnOnMfa();
    const a = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    await codeStep(db, { pendingToken: a.token, code: recoveryCodes[0]!.toUpperCase() }); // case doesn't matter
    const b = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    await expect(codeStep(db, { pendingToken: b.token, code: recoveryCodes[0]! })).rejects.toThrow(AuthError);
    await codeStep(db, { pendingToken: b.token, code: recoveryCodes[1]! });
  });

  it("stops after 5 wrong codes", async () => {
    await turnOnMfa();
    const s = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    for (let i = 0; i < 5; i++) await expect(codeStep(db, { pendingToken: s.token, code: "000000" })).rejects.toThrow(AuthError);
    await expect(codeStep(db, { pendingToken: s.token, code: await appCode() })).rejects.toThrow(/Too many codes/);
  });

  it("turns off only with a valid code", async () => {
    const { session } = await turnOnMfa();
    await expect(disableMfa(db, { adminId, code: "123456", keepTokenHash: hashToken(session.token) })).rejects.toThrow(AuthError);
    await disableMfa(db, { adminId, code: await appCode(adminId, 1), keepTokenHash: hashToken(session.token) });
    const s = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1" });
    expect(s.needsCode).toBe(false);
  });
});

describe("trusted browsers", () => {
  it("skip the code step until two step sign in is set up again", async () => {
    await turnOnMfa();
    const [row] = await db.query<{ mfa_enabled_at: Date }>("SELECT mfa_enabled_at FROM admins WHERE id = $1", [adminId]);
    const device = signDeviceToken(adminId, row!.mfa_enabled_at);
    const s = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1", deviceToken: device });
    expect(s.needsCode).toBe(false);

    // Off and on again: the old cookie no longer matches.
    await db.query("UPDATE admins SET mfa_enabled_at = now() + interval '1 second' WHERE id = $1", [adminId]);
    const again = await signIn(db, { email: "admin@acme.test", password: PASSWORD, ip: "198.51.100.1", deviceToken: device });
    expect(again.needsCode).toBe(true);
  });

  it("can't be forged, moved to another admin, or used after 30 days", () => {
    const at = new Date("2026-12-13T00:00:00Z");
    const token = signDeviceToken("admin-a", at, at.getTime());
    expect(verifyDeviceToken(token, "admin-a", at, at.getTime())).toBe(true);
    expect(verifyDeviceToken(token, "admin-b", at, at.getTime())).toBe(false);
    expect(verifyDeviceToken(token, "admin-a", at, at.getTime() + 31 * 86_400_000)).toBe(false);
    const [data, mac] = token.split(".");
    const tampered = Buffer.from(Buffer.from(data!, "base64url").toString().replace("admin-a", "admin-b")).toString("base64url");
    expect(verifyDeviceToken(`${tampered}.${mac}`, "admin-b", at, at.getTime())).toBe(false);
  });
});

describe("several admins", () => {
  it("invites by link: the link works once and gives the invited email", async () => {
    const { token } = await createInvite(db, { email: "New.Person@Acme.test", invitedBy: adminId });
    expect(await findInvite(db, token)).toEqual({ email: "new.person@acme.test" });
    const { email } = await acceptInvite(db, { token, password: "another long password" });
    expect(email).toBe("new.person@acme.test");
    expect(await findInvite(db, token)).toBeNull();
    await expect(acceptInvite(db, { token, password: "another long password" })).rejects.toThrow(AdminError);

    const admins = await listAdmins(db);
    expect(admins.map((a) => [a.email, a.invitedBy])).toEqual([
      ["admin@acme.test", null],
      ["new.person@acme.test", "admin@acme.test"],
    ]);
    const s = await signIn(db, { email: "new.person@acme.test", password: "another long password", ip: "198.51.100.3" });
    expect(s.needsCode).toBe(false);
  });

  it("refuses to invite an existing admin and expired links", async () => {
    await expect(createInvite(db, { email: "admin@acme.test", invitedBy: adminId })).rejects.toThrow(/already an admin/);
    const { token } = await createInvite(db, { email: "late@acme.test", invitedBy: adminId });
    await db.query("UPDATE invites SET expires_at = now() - interval '1 minute'");
    expect(await findInvite(db, token)).toBeNull();
    await expect(acceptInvite(db, { token, password: "another long password" })).rejects.toThrow(/expired/);
  });

  it("removes other admins and signs them out, but never yourself", async () => {
    const { token } = await createInvite(db, { email: "second@acme.test", invitedBy: adminId });
    const { adminId: second } = await acceptInvite(db, { token, password: "another long password" });
    const theirSession = await signIn(db, { email: "second@acme.test", password: "another long password", ip: "198.51.100.4" });

    await expect(removeAdmin(db, { adminId, by: adminId })).rejects.toThrow(/yourself/);
    await removeAdmin(db, { adminId: second, by: adminId });
    expect(await findSession(db, theirSession.token)).toBeNull();
    expect((await listAdmins(db)).map((a) => a.email)).toEqual(["admin@acme.test"]);
  });
});
