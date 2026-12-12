// POST /api/ext/events: a batch of reports from one browser.
// Reports say THAT something happened (site, kind of data, outcome), never
// WHAT was typed; batchSchema rejects anything else.
import { getDb } from "@/lib/db";
import { batchSchema, storeBatch } from "@/lib/events";
import { json, preflight } from "@/lib/ext-api";
import { checkEnrollmentKey } from "@/lib/org";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";

/** 50 events are a few kilobytes; anything near this is not a real batch. */
const MAX_BODY = 64 * 1024;

export async function POST(request: Request) {
  const ipLimit = await rateLimit(`events-ip:${clientIp(request.headers)}`, 600, 60_000);
  if (!ipLimit.ok) return json({ error: "Too many requests." }, 429, { "Retry-After": String(ipLimit.retryAfterSeconds) });

  const db = await getDb();
  if (!(await checkEnrollmentKey(db, request.headers.get("authorization")))) return json({ error: "Unknown enrollment key." }, 401);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Batch too large." }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "Batch too large." }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Not JSON." }, 400);
  }
  const parsed = batchSchema.safeParse(body);
  // The error says which field is wrong, never echoes values back.
  if (!parsed.success) return json({ error: "Invalid batch.", fields: parsed.error.issues.slice(0, 5).map((i) => i.path.join(".")) }, 422);

  const perBrowser = await rateLimit(`events-install:${parsed.data.installId}`, 120, 60_000);
  if (!perBrowser.ok) return json({ error: "Too many requests." }, 429, { "Retry-After": String(perBrowser.retryAfterSeconds) });

  await storeBatch(db, parsed.data);
  return json({ ok: true, stored: parsed.data.events.length });
}

export const OPTIONS = preflight;
