import { DETECTORS } from "./catalog";
import { sanitizeLabel } from "./detectors/custom";
import { scan } from "./scan";
import { DETECTOR_IDS, type Action, type Decision, type DetectorId, type Evaluation, type Finding, type Policy } from "./types";

/** AI chat sites protected out of the box, with the names shown in the dashboard. */
export const AI_SITES: Record<string, string> = {
  "chatgpt.com": "ChatGPT",
  "chat.openai.com": "ChatGPT",
  "claude.ai": "Claude",
  "gemini.google.com": "Gemini",
  "aistudio.google.com": "Google AI Studio",
  "notebooklm.google.com": "NotebookLM",
  "copilot.microsoft.com": "Microsoft Copilot",
  "m365.cloud.microsoft": "Microsoft 365 Copilot",
  "copilot.cloud.microsoft": "Microsoft 365 Copilot",
  "perplexity.ai": "Perplexity",
  "chat.deepseek.com": "DeepSeek",
  "chat.mistral.ai": "Mistral Le Chat",
  "grok.com": "Grok",
  "poe.com": "Poe",
  "meta.ai": "Meta AI",
  "chat.qwen.ai": "Qwen",
};

export const DEFAULT_SITES = Object.keys(AI_SITES);

/** Display name for a hostname ("www.perplexity.ai" gives "Perplexity"). */
export function siteName(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  for (const [site, name] of Object.entries(AI_SITES)) {
    if (h === site || h.endsWith(`.${site}`)) return name;
  }
  return h;
}

/** Is this hostname covered by the policy's site list? Subdomains of a listed host count. */
export function isProtectedSite(host: string, sites: string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return sites.some((s) => {
    const site = s.toLowerCase().trim().replace(/^www\./, "");
    return site !== "" && (h === site || h.endsWith(`.${site}`));
  });
}

export function defaultPolicy(): Policy {
  const actions = {} as Record<DetectorId, Action>;
  for (const id of DETECTOR_IDS) actions[id] = DETECTORS[id].defaultAction;
  return {
    version: 0,
    actions,
    minConfidence: 0.5,
    allowOverride: true,
    restorePlaceholders: true,
    customTerms: [],
    allowedEmailDomains: ["example.com", "example.org", "example.net"],
    allowlist: [],
    codeMarkers: [],
    minCodeLines: 8,
    fileUploads: "scan",
    nameModel: true,
    sites: [...DEFAULT_SITES],
  };
}

const ACTIONS: readonly Action[] = ["off", "warn", "redact", "block"];

function stringList(v: unknown, max: number, maxLen = 200): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== "string") continue;
    const s = item.trim().slice(0, maxLen);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Turns anything (a server response, stored JSON) into a valid Policy. Unknown
 * fields are dropped and bad values fall back to defaults, so a broken policy
 * can weaken nothing silently: missing actions get the detector default.
 */
export function normalizePolicy(input: unknown): Policy {
  const base = defaultPolicy();
  if (!input || typeof input !== "object") return base;
  const p = input as Record<string, unknown>;
  const actionsIn = (p.actions && typeof p.actions === "object" ? p.actions : {}) as Record<string, unknown>;
  for (const id of DETECTOR_IDS) {
    const a = actionsIn[id];
    if (typeof a === "string" && (ACTIONS as readonly string[]).includes(a)) base.actions[id] = a as Action;
  }
  if (Number.isInteger(p.version) && (p.version as number) >= 0) base.version = p.version as number;
  if (typeof p.minConfidence === "number" && p.minConfidence >= 0 && p.minConfidence <= 1) base.minConfidence = p.minConfidence;
  if (typeof p.allowOverride === "boolean") base.allowOverride = p.allowOverride;
  if (typeof p.restorePlaceholders === "boolean") base.restorePlaceholders = p.restorePlaceholders;
  if (typeof p.nameModel === "boolean") base.nameModel = p.nameModel;
  if (Array.isArray(p.customTerms)) {
    base.customTerms = p.customTerms
      .filter((t): t is { term: string; label?: string } => !!t && typeof t === "object" && typeof (t as { term?: unknown }).term === "string")
      .map((t) => ({ term: t.term.trim().slice(0, 100), label: sanitizeLabel(typeof t.label === "string" ? t.label : "CUSTOMER") }))
      .filter((t) => t.term.length >= 2)
      .slice(0, 5000);
  }
  const hashed = p.customTermHashes as { salt?: unknown; entries?: unknown } | undefined;
  if (hashed && typeof hashed.salt === "string" && /^[0-9a-f]{32}$/.test(hashed.salt) && Array.isArray(hashed.entries)) {
    base.customTermHashes = {
      salt: hashed.salt,
      entries: hashed.entries
        .filter(
          (e): e is { h: string; label?: string; n: number } =>
            !!e && typeof e === "object" && /^[0-9a-f]{16}$/.test(String((e as { h?: unknown }).h)) && Number.isInteger((e as { n?: unknown }).n),
        )
        .filter((e) => e.n >= 1 && e.n <= 8)
        .map((e) => ({ h: e.h, label: sanitizeLabel(typeof e.label === "string" ? e.label : "CUSTOMER"), n: e.n }))
        .slice(0, 5000),
    };
  }
  if (Array.isArray(p.allowedEmailDomains)) base.allowedEmailDomains = stringList(p.allowedEmailDomains, 200, 253).map((d) => d.toLowerCase());
  if (Array.isArray(p.allowlist)) base.allowlist = stringList(p.allowlist, 1000);
  if (Array.isArray(p.codeMarkers)) base.codeMarkers = stringList(p.codeMarkers, 200, 100);
  if (Number.isInteger(p.minCodeLines) && (p.minCodeLines as number) >= 3 && (p.minCodeLines as number) <= 500) base.minCodeLines = p.minCodeLines as number;
  if (p.fileUploads === "allow" || p.fileUploads === "scan" || p.fileUploads === "block") base.fileUploads = p.fileUploads;
  if (Array.isArray(p.sites)) {
    const sites = stringList(p.sites, 200, 253).map((s) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
    if (sites.length) base.sites = sites;
  }
  return base;
}

const RANK: Record<Decision, number> = { allow: 0, redact: 1, warn: 2, block: 3 };

/** The action that really applies: "redact" on something that can't be redacted (code) becomes "warn". */
export function effectiveAction(policy: Policy, detector: DetectorId): Action {
  const a = policy.actions[detector] ?? DETECTORS[detector].defaultAction;
  return a === "redact" && !DETECTORS[detector].redactable ? "warn" : a;
}

/** Combine findings into one decision: the strictest action wins. */
export function decide(findings: Finding[], policy: Policy): Evaluation {
  let decision: Decision = "allow";
  const counts: Partial<Record<DetectorId, number>> = {};
  let canRedact = true;
  for (const f of findings) {
    const a = effectiveAction(policy, f.detector);
    if (a === "off") continue;
    counts[f.detector] = (counts[f.detector] ?? 0) + 1;
    if (RANK[a] > RANK[decision]) decision = a;
    if (a === "block" && !DETECTORS[f.detector].redactable) canRedact = false;
  }
  const kept = findings.filter((f) => effectiveAction(policy, f.detector) !== "off");
  if (!kept.some((f) => DETECTORS[f.detector].redactable)) canRedact = false;
  return { decision, findings: kept, counts, canRedact };
}

export interface EvaluateExtras {
  /** Findings about a file rather than its text (a secret file name). Not positioned in the text. */
  fileFindings?: Finding[];
  /** Findings in the text from the on device name model. */
  modelFindings?: Finding[];
}

/** Scan text under a policy and decide what should happen. */
export function evaluate(text: string, policy: Policy, extras: EvaluateExtras = {}): Evaluation {
  const disabled = new Set(DETECTOR_IDS.filter((id) => policy.actions[id] === "off"));
  const findings = scan(text, {
    customTerms: policy.customTerms,
    hashedTerms: policy.customTermHashes,
    allowedEmailDomains: policy.allowedEmailDomains,
    allowlist: policy.allowlist,
    codeMarkers: policy.codeMarkers,
    minCodeLines: policy.minCodeLines,
    minConfidence: policy.minConfidence,
    disabled,
    extra: extras.modelFindings,
  });
  const fromFile = (extras.fileFindings ?? []).filter((f) => f.confidence >= policy.minConfidence && !disabled.has(f.detector));
  return decide([...fromFile, ...findings], policy);
}
