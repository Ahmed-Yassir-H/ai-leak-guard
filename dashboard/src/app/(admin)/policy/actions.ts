"use server";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { savePolicy } from "@/lib/policy-store";

export type SaveState = { ok?: boolean; version?: number; error?: string } | undefined;

export async function savePolicyAction(_prev: SaveState, form: FormData): Promise<SaveState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Your session ended. Sign in again." };
  const raw = form.get("policy");
  if (typeof raw !== "string" || raw.length > 500_000) return { error: "The policy is too large." };
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return { error: "The policy could not be read." };
  }
  // savePolicy runs the input through normalizePolicy: unknown fields are dropped, bad values fall back to defaults.
  const saved = await savePolicy(await getDb(), input, admin.id);
  return { ok: true, version: saved.version };
}
