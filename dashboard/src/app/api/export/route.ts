// GET /api/export?days=30: reports as a CSV file, for admins.
import { AccessDenied, requireAdminApi } from "@/lib/auth/guard";
import { buildCsv } from "@/lib/csv";
import { getDb } from "@/lib/db";
import { recentEvents } from "@/lib/events";
import { CHANNELS, OUTCOMES, describeCounts, siteName } from "@/components/labels";

export async function GET(request: Request) {
  try {
    await requireAdminApi(request);
  } catch (err) {
    if (err instanceof AccessDenied) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
  const days = new URL(request.url).searchParams.get("days") === "7" ? 7 : 30;
  const rows = await recentEvents(await getDb(), { days, limit: 50_000, includeVisits: true });
  const csv = buildCsv([
    ["Time (UTC)", "AI tool", "Site", "Team", "Report", "How", "What was found", "Outcome", "Policy version", "Browser id"],
    ...rows.map((r) => [
      new Date(r.occurred_at).toISOString(),
      siteName(r.site),
      r.site,
      r.team ?? "",
      r.kind === "detection" ? "Sensitive data caught" : r.kind === "false_alarm" ? "False alarm reported" : "Visited",
      r.channel ? (CHANNELS[r.channel] ?? r.channel) : "",
      r.kind === "visit" ? "" : describeCounts(r.counts),
      r.outcome ? (OUTCOMES[r.outcome]?.label ?? r.outcome) : "",
      r.policy_version ?? "",
      r.install_id,
    ]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ai-leak-guard-reports-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
