// Everything the background service worker does, written against small
// interfaces instead of the chrome.* APIs, so it runs the same in tests, in the
// local test page, and in the real extension.
import { MODEL_MAX_CHARS } from "../shared/ner";
import {
  MAX_EVENTS_PER_BATCH,
  PlaceholderVault,
  normalizePolicy,
  redact,
  type EventBatch,
  type Finding,
  type Policy,
  type TelemetryEvent,
} from "@aileakguard/detector";
import {
  EMPTY_CONFIG,
  STORAGE,
  isEnrolled,
  normalizeDashboardUrl,
  type Config,
  type EventInput,
  type PdfText,
  type Request,
  type ResponseMap,
  type Stats,
  type Status,
} from "../shared/protocol";
import type { ModelClient } from "../shared/model-client";

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface Deps {
  /** Survives browser restarts: config, policy, queued events, stats. */
  local: KV;
  /** Memory only, cleared when the browser closes: the placeholder vaults. */
  session: KV;
  fetch: typeof fetch;
  now: () => Date;
  uuid: () => string;
  version: string;
  /** Settings pushed by IT through Chrome enterprise policy (take priority over the options page). */
  managed?: () => Promise<Partial<Config>>;
  /** Development builds also protect localhost, for the test page. */
  devSites?: string[];
  /** The on device name model (absent in tests). */
  model?: ModelClient;
  /** Reads a PDF (base64) in the offscreen page. */
  pdfText?: (data: string) => Promise<PdfText>;
}

/** Queued events beyond this are dropped, oldest first (e.g. after weeks offline). */
export const MAX_QUEUE = 1000;
const RECENT = 10;

const day = (d: Date) => d.toISOString().slice(0, 10);

export function createBackground(deps: Deps) {
  const { local, session } = deps;

  // Vault writes are queued one after another, so two tabs redacting at the
  // same moment can't hand out the same placeholder number twice.
  let vaultChain: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = vaultChain.then(task, task);
    vaultChain = run.catch(() => undefined);
    return run;
  };

  async function getConfig(): Promise<Config> {
    const stored = { ...EMPTY_CONFIG, ...((await local.get<Config>(STORAGE.config)) ?? {}) };
    const managed: Partial<Config> = deps.managed ? await deps.managed().catch(() => ({})) : {};
    return {
      dashboardUrl: managed.dashboardUrl || stored.dashboardUrl,
      enrollmentKey: managed.enrollmentKey || stored.enrollmentKey,
      team: managed.team || stored.team,
    };
  }

  async function getPolicy(): Promise<Policy> {
    const policy = normalizePolicy(await local.get(STORAGE.policy));
    if (deps.devSites?.length) policy.sites = [...new Set([...policy.sites, ...deps.devSites])];
    return policy;
  }

  async function installId(): Promise<string> {
    let id = await local.get<string>(STORAGE.installId);
    if (!id) {
      id = deps.uuid();
      await local.set(STORAGE.installId, id);
    }
    return id;
  }

  async function redactFor(host: string, text: string, findings: Finding[]) {
    return serial(async () => {
      const key = STORAGE.vault(host);
      const vault = new PlaceholderVault(await session.get(key));
      const result = redact(text, findings, vault);
      await session.set(key, vault.toJSON());
      return { text: result.text, replaced: result.replaced.length };
    });
  }

  async function record(input: EventInput) {
    const policy = await getPolicy();
    const now = deps.now();
    const event: TelemetryEvent = { ...input, id: deps.uuid(), at: now.toISOString(), policyVersion: policy.version };

    if (input.kind === "detection") {
      const stats = (await local.get<Stats>(STORAGE.stats)) ?? { day: day(now), today: 0, total: 0, recent: [] };
      if (stats.day !== day(now)) Object.assign(stats, { day: day(now), today: 0 });
      stats.today += 1;
      stats.total += 1;
      stats.recent = [{ at: event.at, site: event.site, outcome: event.outcome, counts: event.counts }, ...stats.recent].slice(0, RECENT);
      await local.set(STORAGE.stats, stats);
    }

    if (!isEnrolled(await getConfig())) return; // standalone: nothing leaves the browser
    const queue = (await local.get<TelemetryEvent[]>(STORAGE.queue)) ?? [];
    queue.push(event);
    await local.set(STORAGE.queue, queue.slice(-MAX_QUEUE));
  }

  /** One "visit" per AI site per day, so the dashboard can show which tools staff use. */
  async function visit(site: string) {
    const key = STORAGE.visits(day(deps.now()));
    const seen = (await session.get<string[]>(key)) ?? [];
    if (seen.includes(site)) return;
    await session.set(key, [...seen, site]);
    await record({ kind: "visit", site });
  }

  async function api(config: Config, path: string, init: RequestInit = {}) {
    return deps.fetch(`${config.dashboardUrl}${path}`, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        Authorization: `Bearer ${config.enrollmentKey}`,
        "X-Install-Id": await installId(),
      },
      cache: "no-store",
      credentials: "omit",
    });
  }

  async function syncPolicy(): Promise<{ ok: boolean; error?: string; orgName?: string; policyVersion?: number }> {
    const config = await getConfig();
    if (!isEnrolled(config)) return { ok: false, error: "Not connected to a company dashboard." };
    let result: { ok: boolean; error?: string; orgName?: string; policyVersion?: number };
    try {
      const res = await api(config, "/api/ext/policy");
      if (res.status === 401) result = { ok: false, error: "The enrollment key was not accepted." };
      else if (!res.ok) result = { ok: false, error: `Dashboard answered ${res.status}.` };
      else {
        const body = (await res.json()) as { policy?: unknown; orgName?: unknown };
        const policy = normalizePolicy(body.policy);
        await local.set(STORAGE.policy, policy);
        const orgName = typeof body.orgName === "string" ? body.orgName.slice(0, 100) : "";
        await local.set(STORAGE.orgName, orgName);
        result = { ok: true, orgName, policyVersion: policy.version };
      }
    } catch {
      result = { ok: false, error: "Could not reach the dashboard." };
    }
    await local.set(STORAGE.lastSync, { at: deps.now().toISOString(), ok: result.ok, error: result.error });
    return result;
  }

  async function flush(): Promise<number> {
    const config = await getConfig();
    if (!isEnrolled(config)) return 0;
    let sent = 0;
    for (let round = 0; round < 20; round++) {
      const queue = (await local.get<TelemetryEvent[]>(STORAGE.queue)) ?? [];
      if (!queue.length) break;
      const events = queue.slice(0, MAX_EVENTS_PER_BATCH);
      const batch: EventBatch = {
        installId: await installId(),
        ...(config.team ? { team: config.team } : {}),
        extensionVersion: deps.version,
        events,
      };
      let res: Response;
      try {
        res = await api(config, "/api/ext/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batch),
        });
      } catch {
        break; // offline: try again at the next alarm
      }
      // 2xx: delivered. 400/413/422: the batch itself is bad and never will be accepted, so drop it.
      // 401, 429 and 5xx: keep it and retry later.
      if (res.ok || res.status === 400 || res.status === 413 || res.status === 422) {
        const ids = new Set(events.map((e) => e.id));
        const latest = (await local.get<TelemetryEvent[]>(STORAGE.queue)) ?? [];
        await local.set(STORAGE.queue, latest.filter((e) => !ids.has(e.id)));
        if (res.ok) sent += events.length;
      } else {
        break;
      }
    }
    return sent;
  }

  async function connect(input: Config) {
    const dashboardUrl = normalizeDashboardUrl(input.dashboardUrl);
    if (!dashboardUrl) return { ok: false, error: "Use an https:// address (http:// works only for localhost)." };
    const enrollmentKey = input.enrollmentKey.trim();
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(enrollmentKey)) return { ok: false, error: "That doesn't look like an enrollment key." };
    const team = input.team.trim().slice(0, 60);
    await local.set(STORAGE.config, { dashboardUrl, enrollmentKey, team });
    const result = await syncPolicy();
    if (result.ok) void flush();
    return result;
  }

  async function status(): Promise<Status> {
    const config = await getConfig();
    const policy = await getPolicy();
    const now = deps.now();
    const stats = (await local.get<Stats>(STORAGE.stats)) ?? { day: day(now), today: 0, total: 0, recent: [] };
    if (stats.day !== day(now)) Object.assign(stats, { day: day(now), today: 0 });
    return {
      enrolled: isEnrolled(config),
      dashboardUrl: config.dashboardUrl,
      orgName: (await local.get<string>(STORAGE.orgName)) ?? "",
      team: config.team,
      policyVersion: policy.version,
      lastSync: (await local.get(STORAGE.lastSync)) ?? null,
      queued: ((await local.get<TelemetryEvent[]>(STORAGE.queue)) ?? []).length,
      stats,
    };
  }

  async function handle<R extends Request>(req: R): Promise<ResponseMap[R["type"]]> {
    type Out = ResponseMap[R["type"]];
    switch (req.type) {
      case "redact":
        return (await redactFor(req.host, req.text, req.findings)) as Out;
      case "event":
        await record(req.event);
        return { ok: true } as Out;
      case "visit":
        await visit(req.site);
        return { ok: true } as Out;
      case "status":
        return (await status()) as Out;
      case "connect":
        return (await connect(req.config)) as Out;
      case "disconnect":
        await local.remove(STORAGE.config);
        await local.remove(STORAGE.policy);
        await local.remove(STORAGE.orgName);
        await local.remove(STORAGE.queue);
        await local.remove(STORAGE.lastSync);
        return { ok: true } as Out;
      case "sync":
        return (await syncPolicy()) as Out;
      case "getPolicy":
        return (await getPolicy()) as Out;
      case "getVault":
        return ((await session.get(STORAGE.vault(req.host))) ?? null) as Out;
      case "names": {
        if (!deps.model || typeof req.text !== "string") return { spans: null, error: "No name model in this build." } as Out;
        const res = await deps.model.names(req.text.slice(0, MODEL_MAX_CHARS)).catch((err: unknown) => ({ ok: false, error: String(err) }) as const);
        return (res.ok ? { spans: res.spans ?? [], ms: res.ms } : { spans: null, error: res.error }) as Out;
      }
      case "pdfText":
        if (!deps.pdfText || typeof req.data !== "string") return { ok: false, reason: "failed" } as Out;
        return (await deps.pdfText(req.data).catch(() => ({ ok: false, reason: "failed" }) as const)) as Out;
      case "warmup":
        return ((await deps.model?.warmup().catch((err: unknown) => ({ ok: false, error: String(err) }))) ?? { ok: false, error: "No name model in this build." }) as Out;
      default:
        throw new Error("Unknown request");
    }
  }

  return { handle, syncPolicy, flush, getPolicy, getConfig };
}
