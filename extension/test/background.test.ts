import { describe, expect, it } from "vitest";
import { scan, type TelemetryEvent } from "@aileakguard/detector";
import { createBackground, type KV } from "../src/background/core";
import { bindToSender, isAllowedRequest } from "../src/shared/protocol";

describe("who may send which request", () => {
  const base = "chrome-extension://abcdefghijklmnop/";
  it("lets the settings page do everything, even when it is open in a normal tab", () => {
    for (const type of ["status", "connect", "disconnect", "sync", "getPolicy"]) {
      expect(isAllowedRequest(type, `${base}options.html`, base)).toBe(true);
    }
  });
  it("limits content scripts on AI sites to redact, report and read the policy", () => {
    const page = "https://chatgpt.com/c/123";
    expect(["redact", "event", "visit", "getPolicy"].every((t) => isAllowedRequest(t, page, base))).toBe(true);
    expect(["status", "connect", "disconnect", "sync"].some((t) => isAllowedRequest(t, page, base))).toBe(false);
  });
  it("gives a content script only its own site's vault, whatever host it names", () => {
    const claude = "https://claude.ai/chat/1";
    expect(bindToSender({ type: "getVault", host: "chatgpt.com" }, claude, base)).toEqual({ type: "getVault", host: "claude.ai" });
    const redact = { type: "redact" as const, host: "chatgpt.com", text: "x", findings: [] };
    expect(bindToSender(redact, "https://www.perplexity.ai/", base)).toEqual({ ...redact, host: "perplexity.ai" });
    expect(bindToSender({ type: "getVault", host: "chatgpt.com" }, undefined, base)).toBeNull();
    // Other requests, and the extension's own pages, pass through unchanged.
    expect(bindToSender({ type: "getPolicy" }, claude, base)).toEqual({ type: "getPolicy" });
    expect(bindToSender({ type: "getVault", host: "chatgpt.com" }, `${base}popup.html`, base)).toEqual({ type: "getVault", host: "chatgpt.com" });
  });
  it("is not fooled by a lookalike address or a missing type", () => {
    expect(isAllowedRequest("connect", "https://evil.test/?chrome-extension://abcdefghijklmnop/", base)).toBe(false);
    expect(isAllowedRequest(undefined, `${base}popup.html`, base)).toBe(false);
  });
});

function memory(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    set: async (k, v) => void data.set(k, structuredClone(v)),
    remove: async (k) => void data.delete(k),
  };
}

const KEY = "alg_" + "k".repeat(30);

function setup(responder: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const local = memory();
  const session = memory();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let n = 0;
  const bg = createBackground({
    local,
    session,
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return responder(url, init);
    }) as typeof fetch,
    now: () => new Date("2026-12-11T10:00:00Z"),
    uuid: () => `id-${++n}`,
    version: "0.1.0",
  });
  return { bg, local, session, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const policyResponse = () => json({ orgName: "Acme", policy: { version: 3, actions: { email: "block" } } });

describe("background", () => {
  it("in standalone mode keeps local stats but queues nothing to send", async () => {
    const { bg, local } = setup(() => json({}));
    await bg.handle({ type: "event", event: { kind: "detection", site: "chatgpt.com", outcome: "redacted", counts: { email: 1 } } });
    const status = await bg.handle({ type: "status" });
    expect(status.stats.today).toBe(1);
    expect(status.enrolled).toBe(false);
    expect(local.data.get("queue")).toBeUndefined();
  });

  it("refuses plain http dashboards except localhost, and bad keys", async () => {
    const { bg } = setup(policyResponse);
    expect((await bg.handle({ type: "connect", config: { dashboardUrl: "http://leak.example.com", enrollmentKey: KEY, team: "" } })).ok).toBe(false);
    expect((await bg.handle({ type: "connect", config: { dashboardUrl: "https://leak.example.com", enrollmentKey: "short", team: "" } })).ok).toBe(false);
    expect((await bg.handle({ type: "connect", config: { dashboardUrl: "http://localhost:3000/setup", enrollmentKey: KEY, team: "" } })).ok).toBe(true);
  });

  it("connects, downloads the policy, and sends the key only as a bearer header", async () => {
    const { bg, calls } = setup(policyResponse);
    const res = await bg.handle({ type: "connect", config: { dashboardUrl: "https://leak.example.com/anything", enrollmentKey: KEY, team: "Sales" } });
    expect(res).toMatchObject({ ok: true, orgName: "Acme", policyVersion: 3 });
    expect(calls[0]!.url).toBe("https://leak.example.com/api/ext/policy");
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0]!.init!.credentials).toBe("omit");
    expect((await bg.getPolicy()).actions.email).toBe("block");
  });

  it("sends queued events in batches of 50, keeps them on server errors, drops rejected ones", async () => {
    let mode: "ok" | "down" | "reject" = "down";
    const { bg, local } = setup((url) => (url.endsWith("/policy") ? policyResponse() : mode === "ok" ? json({ ok: true }) : json({}, mode === "down" ? 503 : 400)));
    await bg.handle({ type: "connect", config: { dashboardUrl: "https://leak.example.com", enrollmentKey: KEY, team: "" } });
    for (let i = 0; i < 120; i++) await bg.handle({ type: "event", event: { kind: "detection", site: "claude.ai", outcome: "redacted", counts: { email: 1 } } });

    expect(await bg.flush()).toBe(0);
    expect((local.data.get("queue") as TelemetryEvent[]).length).toBe(120);

    mode = "ok";
    expect(await bg.flush()).toBe(120);
    expect(local.data.get("queue")).toEqual([]);

    await bg.handle({ type: "event", event: { kind: "detection", site: "claude.ai", outcome: "blocked" } });
    mode = "reject";
    await bg.flush();
    expect(local.data.get("queue")).toEqual([]);
  });

  it("never puts text or values in a queued event", async () => {
    const { bg, local } = setup(policyResponse);
    await bg.handle({ type: "connect", config: { dashboardUrl: "https://leak.example.com", enrollmentKey: KEY, team: "" } });
    await bg.handle({ type: "event", event: { kind: "detection", site: "chatgpt.com", channel: "paste", decision: "warn", outcome: "redacted", counts: { email: 2 } } });
    const [event] = local.data.get("queue") as TelemetryEvent[];
    expect(Object.keys(event!).sort()).toEqual(["at", "channel", "counts", "decision", "id", "kind", "outcome", "policyVersion", "site"]);
  });

  it("counts a site visit once per day", async () => {
    const { bg, local } = setup(policyResponse);
    await bg.handle({ type: "connect", config: { dashboardUrl: "https://leak.example.com", enrollmentKey: KEY, team: "" } });
    await bg.handle({ type: "visit", site: "gemini.google.com" });
    await bg.handle({ type: "visit", site: "gemini.google.com" });
    expect((local.data.get("queue") as TelemetryEvent[]).filter((e) => e.kind === "visit")).toHaveLength(1);
  });

  it("gives two tabs redacting at the same moment different placeholders", async () => {
    const { bg } = setup(policyResponse);
    const a = "a@one.com";
    const b = "b@two.com";
    const [ra, rb] = await Promise.all([
      bg.handle({ type: "redact", host: "chatgpt.com", text: a, findings: scan(a) }),
      bg.handle({ type: "redact", host: "chatgpt.com", text: b, findings: scan(b) }),
    ]);
    expect(new Set([ra.text, rb.text])).toEqual(new Set(["[EMAIL_1]", "[EMAIL_2]"]));
  });

  it("returns each site's own vault and nothing for a site with none", async () => {
    const { bg } = setup(policyResponse);
    const text = "a@one.com";
    await bg.handle({ type: "redact", host: "chatgpt.com", text, findings: scan(text) });
    expect(JSON.stringify(await bg.handle({ type: "getVault", host: "chatgpt.com" }))).toContain("a@one.com");
    expect(await bg.handle({ type: "getVault", host: "claude.ai" })).toBeNull();
  });
});
