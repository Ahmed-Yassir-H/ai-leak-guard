// Reports from browsers: validation, storage and the numbers the dashboard shows.
//
// Validation is strict on purpose. Every field is an enum, a number, a uuid or
// a hostname, and unknown fields are rejected, so a report has no place to
// carry what an employee typed, even from a modified extension.
import "server-only";
import { z } from "zod";
import { DETECTOR_IDS, MAX_EVENTS_PER_BATCH } from "@aileakguard/detector";
import type { Db } from "@/lib/db";

const counts = z.partialRecord(z.enum(DETECTOR_IDS), z.number().int().min(0).max(100_000));

const eventSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["detection", "false_alarm", "visit"]),
  at: z.iso.datetime({ offset: true }),
  site: z
    .string()
    .max(253)
    .transform((s) => s.toLowerCase().replace(/^www\./, ""))
    .pipe(z.string().regex(/^[a-z0-9.-]{1,253}$/)),
  channel: z.enum(["paste", "drop", "upload", "submit"]).optional(),
  decision: z.enum(["allow", "redact", "warn", "block"]).optional(),
  outcome: z.enum(["auto_redacted", "redacted", "sent_anyway", "cancelled", "blocked"]).optional(),
  counts: counts.optional(),
  policyVersion: z.number().int().min(0).max(1_000_000_000).optional(),
});

export const batchSchema = z.strictObject({
  installId: z.uuid(),
  team: z.string().trim().max(60).optional(),
  extensionVersion: z.string().max(40).regex(/^[\w.+-]+$/),
  events: z.array(eventSchema).min(1).max(MAX_EVENTS_PER_BATCH),
});

export type Batch = z.infer<typeof batchSchema>;

/** Device clocks can be wrong: times outside [30 days ago, 5 minutes ahead] are replaced by the receive time. */
function clampTime(iso: string, now: number) {
  const t = Date.parse(iso);
  return t > now - 30 * 86_400_000 && t < now + 5 * 60_000 ? new Date(t).toISOString() : new Date(now).toISOString();
}

export async function storeBatch(db: Db, batch: Batch) {
  const now = Date.now();
  const team = batch.team || null;
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO installs (install_id, team, extension_version) VALUES ($1, $2, $3)
       ON CONFLICT (install_id) DO UPDATE SET team = EXCLUDED.team, extension_version = EXCLUDED.extension_version, last_seen = now()`,
      [batch.installId, team, batch.extensionVersion],
    );
    for (const e of batch.events) {
      // ON CONFLICT DO NOTHING: a batch retried after a network error isn't counted twice.
      await tx.query(
        `INSERT INTO events (id, install_id, team, kind, site, channel, decision, outcome, counts, policy_version, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [
          e.id,
          batch.installId,
          team,
          e.kind,
          e.site,
          e.channel ?? null,
          e.decision ?? null,
          e.outcome ?? null,
          JSON.stringify(e.counts ?? {}),
          e.policyVersion ?? null,
          clampTime(e.at, now),
        ],
      );
    }
  });
}

// ---------- numbers for the dashboard ----------

const SAFE = "('auto_redacted', 'redacted', 'blocked', 'cancelled')";

export async function overview(db: Db, days: number) {
  const [totals] = await db.query<{
    detections: number;
    kept_safe: number;
    sent_anyway: number;
    false_alarms: number;
    browsers: number;
    sites: number;
  }>(
    `SELECT count(*) FILTER (WHERE kind = 'detection')::int AS detections,
            count(*) FILTER (WHERE kind = 'detection' AND outcome IN ${SAFE})::int AS kept_safe,
            count(*) FILTER (WHERE kind = 'detection' AND outcome = 'sent_anyway')::int AS sent_anyway,
            count(*) FILTER (WHERE kind = 'false_alarm')::int AS false_alarms,
            count(DISTINCT install_id)::int AS browsers,
            count(DISTINCT site)::int AS sites
       FROM events WHERE occurred_at >= now() - make_interval(days => $1)`,
    [days],
  );

  const daily = await db.query<{ day: string; kept_safe: number; sent_anyway: number }>(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            count(e.id) FILTER (WHERE e.outcome IN ${SAFE})::int AS kept_safe,
            count(e.id) FILTER (WHERE e.outcome = 'sent_anyway')::int AS sent_anyway
       FROM generate_series(date_trunc('day', now() AT TIME ZONE 'UTC') - make_interval(days => $1 - 1),
                            date_trunc('day', now() AT TIME ZONE 'UTC'), interval '1 day') AS d(day)
       LEFT JOIN events e ON e.kind = 'detection' AND date_trunc('day', e.occurred_at AT TIME ZONE 'UTC') = d.day
      GROUP BY d.day ORDER BY d.day`,
    [days],
  );

  const byDetector = await db.query<{ detector: string; n: number }>(
    `SELECT c.key AS detector, sum(c.value::int)::int AS n
       FROM events e, jsonb_each_text(e.counts) c
      WHERE e.kind = 'detection' AND e.occurred_at >= now() - make_interval(days => $1)
      GROUP BY c.key ORDER BY n DESC`,
    [days],
  );

  const falseAlarms = await db.query<{ detector: string; n: number }>(
    `SELECT c.key AS detector, count(*)::int AS n
       FROM events e, jsonb_each_text(e.counts) c
      WHERE e.kind = 'false_alarm' AND e.occurred_at >= now() - make_interval(days => $1)
      GROUP BY c.key ORDER BY n DESC`,
    [days],
  );

  const bySite = await db.query<{ site: string; browsers: number; detections: number; sent_anyway: number }>(
    `SELECT site,
            count(DISTINCT install_id)::int AS browsers,
            count(*) FILTER (WHERE kind = 'detection')::int AS detections,
            count(*) FILTER (WHERE kind = 'detection' AND outcome = 'sent_anyway')::int AS sent_anyway
       FROM events WHERE occurred_at >= now() - make_interval(days => $1)
      GROUP BY site ORDER BY browsers DESC, detections DESC`,
    [days],
  );

  const byTeam = await db.query<{ team: string | null; browsers: number; detections: number; sent_anyway: number }>(
    `SELECT team,
            count(DISTINCT install_id)::int AS browsers,
            count(*) FILTER (WHERE kind = 'detection')::int AS detections,
            count(*) FILTER (WHERE kind = 'detection' AND outcome = 'sent_anyway')::int AS sent_anyway
       FROM events WHERE occurred_at >= now() - make_interval(days => $1)
      GROUP BY team ORDER BY detections DESC`,
    [days],
  );

  return { totals: totals!, daily, byDetector, falseAlarms, bySite, byTeam };
}

export type EventRow = {
  id: string;
  occurred_at: Date;
  received_at: Date;
  install_id: string;
  team: string | null;
  kind: string;
  site: string;
  channel: string | null;
  decision: string | null;
  outcome: string | null;
  counts: Record<string, number>;
  policy_version: number | null;
};

export async function recentEvents(db: Db, opts: { days: number; limit: number; includeVisits?: boolean }) {
  return db.query<EventRow>(
    `SELECT id, occurred_at, received_at, install_id, team, kind, site, channel, decision, outcome, counts, policy_version
       FROM events
      WHERE occurred_at >= now() - make_interval(days => $1) AND ($3 OR kind <> 'visit')
      ORDER BY occurred_at DESC LIMIT $2`,
    [opts.days, opts.limit, opts.includeVisits ?? false],
  );
}
