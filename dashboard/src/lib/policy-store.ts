// Policies are never edited in place: each save is a new version, so the
// dashboard keeps a history and each report says which version was in force.
import "server-only";
import { hashCustomTerms, normalizePolicy, type Policy } from "@aileakguard/detector";
import type { Db } from "@/lib/db";

export async function latestPolicy(db: Db): Promise<Policy> {
  const [row] = await db.query<{ version: number; policy: unknown }>("SELECT version, policy FROM policies ORDER BY version DESC LIMIT 1");
  if (!row) return normalizePolicy({ version: 0 });
  return normalizePolicy({ ...(row.policy as object), version: row.version });
}

/** Saves a new version and returns it. Input is untrusted: it goes through normalizePolicy. */
export async function savePolicy(db: Db, input: unknown, adminId: string): Promise<Policy> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ next: number }>("SELECT coalesce(max(version), 0)::int + 1 AS next FROM policies");
    const policy = normalizePolicy({ ...(input as object), version: row!.next });
    await tx.query("INSERT INTO policies (version, policy, created_by) VALUES ($1, $2, $3)", [policy.version, JSON.stringify(policy), adminId]);
    return policy;
  });
}

/**
 * The policy as browsers receive it: company terms only as salted hashes, so the readable
 * list (often customer names) is never stored on employees' laptops. Admins still see and
 * edit the readable list here.
 */
export function policyForBrowsers(policy: Policy, termSalt: string): Policy {
  return { ...policy, customTerms: [], customTermHashes: hashCustomTerms(policy.customTerms, termSalt) };
}

export async function policyHistory(db: Db, limit = 10) {
  return db.query<{ version: number; created_at: Date; email: string | null }>(
    `SELECT p.version, p.created_at, a.email
       FROM policies p LEFT JOIN admins a ON a.id = p.created_by
      ORDER BY p.version DESC LIMIT $1`,
    [limit],
  );
}
