// Placeholders: "jane@acme.com" goes to the AI as "[EMAIL_1]", and the vault
// remembers the pair so the AI's answer can show the real value again on the
// employee's screen. The vault lives only in the browser's memory.
import { DETECTORS } from "./catalog";
import type { Finding } from "./types";

export interface VaultData {
  /** Last number used per label. */
  counters: Record<string, number>;
  /** "[EMAIL_1]" -> "jane@acme.com" */
  values: Record<string, string>;
}

/** Placeholders look like [EMAIL_1] or [CUSTOMER_12]. */
export const PLACEHOLDER_RE = /\[([A-Z][A-Z0-9_]{0,30}_\d{1,5})\]/g;

/** The vault forgets its oldest entries beyond this, so memory stays bounded. */
export const MAX_VAULT_ENTRIES = 5000;

export class PlaceholderVault {
  private counters = new Map<string, number>();
  private byPlaceholder = new Map<string, string>();
  private byValue = new Map<string, string>();

  constructor(data?: Partial<VaultData> | null) {
    if (data?.counters) for (const [k, v] of Object.entries(data.counters)) if (Number.isInteger(v)) this.counters.set(k, v);
    if (data?.values) {
      for (const [placeholder, value] of Object.entries(data.values)) {
        if (typeof value !== "string") continue;
        this.byPlaceholder.set(placeholder, value);
        this.byValue.set(this.key(placeholder.slice(1, placeholder.lastIndexOf("_")), value), placeholder);
      }
    }
  }

  private key(label: string, value: string) {
    return `${label}\u0000${value}`;
  }

  get size() {
    return this.byPlaceholder.size;
  }

  /** The same value always gets the same placeholder, so the AI can tell people apart. */
  placeholderFor(label: string, value: string): string {
    const k = this.key(label, value);
    const existing = this.byValue.get(k);
    if (existing) return existing;
    const n = (this.counters.get(label) ?? 0) + 1;
    this.counters.set(label, n);
    const placeholder = `[${label}_${n}]`;
    this.byPlaceholder.set(placeholder, value);
    this.byValue.set(k, placeholder);
    while (this.byPlaceholder.size > MAX_VAULT_ENTRIES) {
      const [oldest, oldValue] = this.byPlaceholder.entries().next().value as [string, string];
      this.byPlaceholder.delete(oldest);
      this.byValue.delete(this.key(oldest.slice(1, oldest.lastIndexOf("_")), oldValue));
    }
    return placeholder;
  }

  lookup(placeholder: string): string | undefined {
    return this.byPlaceholder.get(placeholder);
  }

  toJSON(): VaultData {
    return { counters: Object.fromEntries(this.counters), values: Object.fromEntries(this.byPlaceholder) };
  }
}

export interface Redaction {
  text: string;
  replaced: Array<{ placeholder: string; finding: Finding }>;
}

/** Replace every redactable finding with its placeholder. Source code and file findings are left as they are. */
export function redact(text: string, findings: Finding[], vault: PlaceholderVault): Redaction {
  const redactable = findings
    .filter((f) => DETECTORS[f.detector].redactable && f.end <= text.length)
    .sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  const replaced: Redaction["replaced"] = [];
  let cursor = 0;
  for (const f of redactable) {
    if (f.start < cursor) continue; // overlapping finding: the earlier one already covers it
    const placeholder = vault.placeholderFor(f.label, text.slice(f.start, f.end));
    parts.push(text.slice(cursor, f.start), placeholder);
    replaced.push({ placeholder, finding: f });
    cursor = f.end;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(""), replaced };
}

/** Put real values back. Unknown placeholders are left untouched. */
export function restore(text: string, vault: PlaceholderVault): string {
  if (!text.includes("[")) return text;
  return text.replace(PLACEHOLDER_RE, (whole) => vault.lookup(whole) ?? whole);
}

/** A short masked preview for the warning dialog: "sk-p••••••••3fQa". */
export function maskValue(value: string): string {
  const v = value.replace(/\s+/g, " ").trim();
  if (v.length <= 6) return "•".repeat(Math.max(4, v.length));
  const keep = v.length >= 16 ? 4 : 2;
  return `${v.slice(0, keep)}${"•".repeat(Math.min(10, v.length - keep * 2))}${v.slice(-keep)}`;
}
