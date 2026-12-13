"use server";
// Server actions for setup, sign in and sign out. Next.js checks that these
// are called from our own pages (Origin header), so they can't be triggered
// by another website.
import { createHash, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError, codeStep, signIn } from "@/lib/auth/login";
import { ADMIN_COOKIE, createSession, deleteSession, sessionCookieOptions } from "@/lib/auth/session";
import { DEVICE_COOKIE, deviceCookieOptions, signDeviceToken } from "@/lib/auth/trusted-device";
import { getDb } from "@/lib/db";
import { isProduction, setupToken } from "@/lib/env";
import { logActivity } from "@/lib/activity";
import { AdminError, acceptInvite } from "@/lib/admins";
import { SetupError, setUpOrganization } from "@/lib/org";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";

export type FormState = { error?: string; email?: string } | undefined;

/** Compares secrets in constant time (hashing first makes the lengths equal). */
const sameSecret = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
};

export async function setupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  const limit = await rateLimit(`setup-ip:${clientIp(await headers())}`, 10, 15 * 60_000, db);
  if (!limit.ok) return { error: "Too many attempts. Try again later." };
  if (isProduction) {
    const expected = setupToken();
    if (!expected) return { error: "Set SETUP_TOKEN on the server first, then enter it here." };
    if (!sameSecret(field(form, "setupToken"), expected)) return { error: "The setup token is not correct." };
  }
  try {
    const adminId = await setUpOrganization(db, { orgName: field(form, "orgName"), email: field(form, "email"), password: field(form, "password") });
    await logActivity(db, { adminId, action: "org_created" });
    const { token, expiresAt } = await createSession(db, adminId);
    (await cookies()).set(ADMIN_COOKIE, token, sessionCookieOptions(expiresAt));
  } catch (err) {
    if (err instanceof SetupError) return { error: err.message, email: field(form, "email") };
    throw err;
  }
  redirect("/connect");
}

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const jar = await cookies();
  let needsCode = false;
  try {
    const db = await getDb();
    const session = await signIn(db, {
      email,
      password: field(form, "password"),
      ip: clientIp(await headers()),
      deviceToken: jar.get(DEVICE_COOKIE)?.value,
    });
    // A session waiting for its code goes in the same cookie: it opens no admin page (guard.ts).
    jar.set(ADMIN_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    needsCode = session.needsCode;
    if (!needsCode) await logActivity(db, { adminId: session.adminId, action: "signed_in" });
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, email };
    throw err;
  }
  redirect(needsCode ? "/login/verify" : "/overview");
}

export async function verifyCodeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const jar = await cookies();
  try {
    const db = await getDb();
    const session = await codeStep(db, { pendingToken: jar.get(ADMIN_COOKIE)?.value, code: field(form, "code") });
    await logActivity(db, { adminId: session.adminId, action: "signed_in", detail: "With a two step code" });
    jar.set(ADMIN_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    if (form.get("trust") === "on") jar.set(DEVICE_COOKIE, signDeviceToken(session.adminId, session.mfaEnabledAt), deviceCookieOptions());
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message };
    throw err;
  }
  redirect("/overview");
}

/** Accepting an invite link: choose a password, then you are signed in. */
export async function acceptInviteAction(token: string, _prev: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  const limit = await rateLimit(`invite-ip:${clientIp(await headers())}`, 10, 15 * 60_000, db);
  if (!limit.ok) return { error: "Too many attempts. Try again later." };
  try {
    const { adminId } = await acceptInvite(db, { token, password: field(form, "password") });
    await logActivity(db, { adminId, action: "invite_accepted" });
    const { token: sessionToken, expiresAt } = await createSession(db, adminId);
    (await cookies()).set(ADMIN_COOKIE, sessionToken, sessionCookieOptions(expiresAt));
  } catch (err) {
    if (err instanceof AdminError) return { error: err.message };
    throw err;
  }
  redirect("/overview");
}

export async function signOutAction() {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await deleteSession(await getDb(), token);
  jar.delete(ADMIN_COOKIE);
  redirect("/login");
}
