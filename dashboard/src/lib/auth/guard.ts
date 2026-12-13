// Decides who may use the admin area. Every admin page, action and API calls
// one of these, so the rule lives in one place. src/proxy.ts only does a quick
// cookie check to redirect early; it is never the real check.
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { isSameOrigin } from "@/lib/security/same-origin";
import { ADMIN_COOKIE, findSession, type SessionAdmin } from "./session";

export class AccessDenied extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
  }
}

const currentSession = cache(async (): Promise<(SessionAdmin & { token: string }) | null> => {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const session = await findSession(await getDb(), token);
  return session && token ? { ...session, token } : null;
});

/** The signed in admin, or null. Checked against the database on every request; a session still waiting for its code doesn't count. */
export const getCurrentAdmin = cache(async () => {
  const session = await currentSession();
  return session && !session.awaitingMfa ? session : null;
});

/** A session that passed the password step and waits for the authenticator code, or null. */
export const getPendingSignIn = cache(async () => {
  const session = await currentSession();
  return session?.awaitingMfa ? session : null;
});

export async function requireAdminPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  return admin;
}

/** For admin route handlers: same site, signed in. (Server actions get Next's own origin check.) */
export async function requireAdminApi(request: Request) {
  if (!isSameOrigin(request)) throw new AccessDenied("Requests from other websites are not allowed.", 403);
  const admin = await getCurrentAdmin();
  if (!admin) throw new AccessDenied("Please sign in.", 401);
  return admin;
}
