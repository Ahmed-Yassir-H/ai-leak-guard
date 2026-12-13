// The public demo computes its numbers in memory. These tests load the same
// made up reports into a real database and check the dashboard's SQL gives the
// same numbers, so the demo shows what the real dashboard would show.
import { randomUUID } from "node:crypto";
import { evaluate } from "@aileakguard/detector";
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "@/lib/db";
import { overview } from "@/lib/events";
import { demoEvents, demoOverview, demoPolicy, demoRecentEvents } from "@/lib/demo-data";

const byKey = <T extends Record<string, unknown>>(rows: T[], key: keyof T) =>
  [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

describe("public demo data", () => {
  it("gives the same numbers as the dashboard's SQL over the same reports", async () => {
    const now = Date.now();
    const events = demoEvents(now);
    expect(events.length).toBeGreaterThan(300);

    const db = await openMemoryDb();
    for (const id of new Set(events.map((e) => e.install_id)))
      await db.query("INSERT INTO installs (install_id) VALUES ($1)", [id]);
    for (const e of events)
      await db.query(
        `INSERT INTO events (id, install_id, team, kind, site, channel, decision, outcome, counts, policy_version, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [randomUUID(), e.install_id, e.team, e.kind, e.site, e.channel, e.decision, e.outcome, JSON.stringify(e.counts), e.policy_version, e.occurred_at.toISOString()],
      );

    for (const days of [7, 30]) {
      const sql = await overview(db, days);
      const demo = demoOverview(days, now);
      expect(demo.totals).toEqual(sql.totals);
      expect(demo.daily).toEqual(sql.daily);
      expect(byKey(demo.byDetector, "detector")).toEqual(byKey(sql.byDetector, "detector"));
      expect(byKey(demo.falseAlarms, "detector")).toEqual(byKey(sql.falseAlarms, "detector"));
      expect(byKey(demo.bySite, "site")).toEqual(byKey(sql.bySite, "site"));
      expect(byKey(demo.byTeam, "team")).toEqual(byKey(sql.byTeam, "team"));
    }
  });

  it("is the same for everyone on a day, and never in the future", () => {
    const now = Date.now();
    expect(demoEvents(now)).toEqual(demoEvents(now));
    expect(demoEvents(now).every((e) => e.occurred_at.getTime() <= now)).toBe(true);
    const rows = demoRecentEvents(30, 200, now);
    expect(rows.length).toBe(200);
    expect(rows.some((e) => e.kind === "visit")).toBe(false);
    expect(rows.map((e) => e.occurred_at.getTime())).toEqual(rows.map((e) => e.occurred_at.getTime()).sort((a, b) => b - a));
  });

  it("has a policy whose company terms the Try it box catches", () => {
    const ev = evaluate("Can you summarise the Kestrel Foods contract for Project Lantern?", demoPolicy());
    expect(ev.findings.filter((f) => f.detector === "custom_term").map((f) => f.label)).toEqual(["CUSTOMER", "PROJECT"]);
  });
});
