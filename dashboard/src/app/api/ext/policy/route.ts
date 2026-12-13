// GET /api/ext/policy: the current policy, for browsers holding the enrollment key.
import { getDb } from "@/lib/db";
import { json, preflight } from "@/lib/ext-api";
import { checkEnrollmentKey, getOrg } from "@/lib/org";
import { latestPolicy, policyForBrowsers } from "@/lib/policy-store";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  const limit = await rateLimit(`policy-ip:${clientIp(request.headers)}`, 300, 60_000);
  if (!limit.ok) return json({ error: "Too many requests." }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
  const db = await getDb();
  if (!(await checkEnrollmentKey(db, request.headers.get("authorization")))) return json({ error: "Unknown enrollment key." }, 401);
  const [org, policy] = await Promise.all([getOrg(db), latestPolicy(db)]);
  if (!org) return json({ error: "Not set up yet." }, 404);
  return json({ orgName: org.name, policy: policyForBrowsers(policy, org.termSalt) });
}

export const OPTIONS = preflight;
