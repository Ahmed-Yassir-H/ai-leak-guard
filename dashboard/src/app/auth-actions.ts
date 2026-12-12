"use server";
// Server actions for setup, sign in and sign out. Next.js checks that these
// are called from our own pages (Origin header), so they can't be triggered
// by another website.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError, signIn } from "@/lib/auth/login";
import { ADMIN_COOKIE, createSession, deleteSession, sessionCookieOptions } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isProduction, setupToken } from "@/lib/env";
import { SetupError, setUpOrganization } from "@/lib/org";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";

export type FormState = { error?: string; email?: string } | undefined;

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
    if (field(form, "setupToken") !== expected) return { error: "The setup token is not correct." };
  }
  try {
    const adminId = await setUpOrganization(db, { orgName: field(form, "orgName"), email: field(form, "email"), password: field(form, "password") });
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
  try {
    const { token, expiresAt } = await signIn(await getDb(), { email, password: field(form, "password"), ip: clientIp(await headers()) });
    (await cookies()).set(ADMIN_COOKIE, token, sessionCookieOptions(expiresAt));
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, email };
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
