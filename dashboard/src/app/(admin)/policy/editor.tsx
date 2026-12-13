"use client";
import { useActionState, useEffect, useMemo, useState } from "react";
import {
  AI_SITES,
  CATEGORY_NAMES,
  DETECTORS,
  DETECTOR_IDS,
  PlaceholderVault,
  evaluate,
  redact,
  sanitizeLabel,
  type Action,
  type Category,
  type Policy,
} from "@aileakguard/detector";
import { Card, CardTitle, buttonClass, inputClass } from "@/components/ui";
import { savePolicyAction } from "./actions";

const ACTIONS: Array<{ value: Action; label: string }> = [
  { value: "off", label: "Off" },
  { value: "warn", label: "Warn" },
  { value: "redact", label: "Replace" },
  { value: "block", label: "Block" },
];

const SENSITIVITY = [
  { value: 0.7, label: "Relaxed", hint: "Fewest false alarms. Only clear cut matches." },
  { value: 0.5, label: "Balanced", hint: "Recommended. Checksums and context keep noise low." },
  { value: 0.35, label: "Strict", hint: "Catches more, including bare ID numbers. More false alarms." },
];

const CATEGORIES: Category[] = ["secret", "personal", "financial", "code", "custom"];

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

function termsToText(p: Policy) {
  return p.customTerms.map((t) => (t.label === "CUSTOMER" ? t.term : `${t.term} | ${t.label}`)).join("\n");
}
function textToTerms(s: string) {
  return lines(s).map((l) => {
    const [term, label] = l.split("|").map((x) => x.trim());
    return { term: term ?? "", label: sanitizeLabel(label || "CUSTOMER") };
  });
}

/** What the demo's Try it box starts with: made up values the checks catch. Edit it to try your own. */
const DEMO_SAMPLE =
  "Can you write a follow up to Priya Shah at Kestrel Foods about Project Lantern? Her email is priya.shah@kestrelfoods.example and the refund goes to card 4539 1488 0343 6467.";

type History = Array<{ version: number; at: string; by: string | null }>;

export function PolicyEditor({
  initial,
  falseAlarms,
  history,
  demo = false,
}: {
  initial: Policy;
  falseAlarms: Record<string, number>;
  history: History;
  /** The public demo: everything can be tried, nothing is saved. */
  demo?: boolean;
}) {
  const [policy, setPolicy] = useState<Policy>(initial);
  const [termsText, setTermsText] = useState(termsToText(initial));
  const [state, formAction, pending] = useActionState(savePolicyAction, undefined);
  const [sample, setSample] = useState(demo ? DEMO_SAMPLE : "");

  const draft: Policy = useMemo(() => ({ ...policy, customTerms: textToTerms(termsText) }), [policy, termsText]);
  const set = <K extends keyof Policy>(key: K, value: Policy[K]) => setPolicy((p) => ({ ...p, [key]: value }));
  const version = state?.version ?? initial.version;
  const snapshot = (p: Policy) => JSON.stringify({ ...p, version: 0 });
  const [saved, setSaved] = useState(() => snapshot(initial));
  useEffect(() => {
    if (state?.ok) setSaved(snapshot(draft));
    // Only when a save finishes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const dirty = snapshot(draft) !== saved;

  const test = useMemo(() => {
    if (!sample.trim()) return null;
    const ev = evaluate(sample, draft);
    return { ev, redacted: redact(sample, ev.findings, new PlaceholderVault()).text };
  }, [sample, draft]);

  return (
    <form action={demo ? undefined : formAction} onSubmit={demo ? (e) => e.preventDefault() : undefined} className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <input type="hidden" name="policy" value={JSON.stringify(draft)} />
      <div className="space-y-6">
        <Card>
          <CardTitle hint="Replace swaps the value for a placeholder like [EMAIL_1] so the AI still helps; the real value comes back on the employee's screen. Warn asks first. Block stops it.">
            What to look for
          </CardTitle>
          <div className="space-y-6">
            {CATEGORIES.map((cat) => (
              <fieldset key={cat}>
                <legend className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">{CATEGORY_NAMES[cat]}</legend>
                <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {DETECTOR_IDS.filter((id) => DETECTORS[id].category === cat).map((id) => {
                    const d = DETECTORS[id];
                    return (
                      <div key={id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">
                            {d.name}
                            {falseAlarms[id] ? (
                              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                {falseAlarms[id]} false {falseAlarms[id] === 1 ? "alarm" : "alarms"} in 30 days
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">{d.description}</p>
                        </div>
                        <div role="radiogroup" aria-label={`${d.name}: action`} className="inline-flex rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-zinc-700">
                          {ACTIONS.map((a) => {
                            const disabled = a.value === "redact" && !d.redactable;
                            const on = policy.actions[id] === a.value;
                            return (
                              <button
                                key={a.value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                disabled={disabled}
                                title={disabled ? "This kind of data can't be replaced by a placeholder" : undefined}
                                onClick={() => set("actions", { ...policy.actions, [id]: a.value })}
                                className={`rounded-md px-2.5 py-1 font-medium disabled:cursor-not-allowed disabled:opacity-30 ${
                                  on
                                    ? a.value === "block"
                                      ? "bg-red-600 text-white"
                                      : a.value === "off"
                                        ? "bg-zinc-500 text-white"
                                        : "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                                }`}
                              >
                                {a.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        </Card>

        <Card>
          <CardTitle hint="How sure a match must be before anyone is interrupted. False alarms make people turn tools off, so start balanced.">Sensitivity</CardTitle>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Sensitivity">
            {SENSITIVITY.map((s) => (
              <label
                key={s.value}
                className={`cursor-pointer rounded-lg border p-3 text-sm ${policy.minConfidence === s.value ? "border-indigo-500 ring-2 ring-indigo-500/20" : "border-zinc-200 dark:border-zinc-700"}`}
              >
                <input type="radio" name="sensitivity" className="sr-only" checked={policy.minConfidence === s.value} onChange={() => set("minConfidence", s.value)} />
                <span className="font-semibold">{s.label}</span>
                <span className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{s.hint}</span>
              </label>
            ))}
          </div>
        </Card>

        <Card>
          <CardTitle hint="Words that are sensitive for your company. One per line. Add a label after a | to name the placeholder, for example Project Falcon | PROJECT.">
            Your company's terms
          </CardTitle>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="terms" className="mb-1 block text-sm font-medium">
                Customer and project names
              </label>
              <textarea id="terms" rows={6} className={`${inputClass} font-mono`} value={termsText} onChange={(e) => setTermsText(e.target.value)} placeholder={"Northwind Traders\nProject Falcon | PROJECT"} />
            </div>
            <div>
              <label htmlFor="markers" className="mb-1 block text-sm font-medium">
                Code markers
              </label>
              <textarea
                id="markers"
                rows={6}
                className={`${inputClass} font-mono`}
                value={policy.codeMarkers.join("\n")}
                onChange={(e) => set("codeMarkers", lines(e.target.value))}
                placeholder={"@acme/\ncom.acme.\nCopyright Acme"}
              />
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">If set, only code containing one of these counts as company code. Leave empty to flag any code.</p>
            </div>
            <div>
              <label htmlFor="domains" className="mb-1 block text-sm font-medium">
                Email domains that are fine to share
              </label>
              <textarea
                id="domains"
                rows={3}
                className={`${inputClass} font-mono`}
                value={policy.allowedEmailDomains.join("\n")}
                onChange={(e) => set("allowedEmailDomains", lines(e.target.value))}
              />
            </div>
            <div>
              <label htmlFor="allowlist" className="mb-1 block text-sm font-medium">
                Values never to flag
              </label>
              <textarea
                id="allowlist"
                rows={3}
                className={`${inputClass} font-mono`}
                value={policy.allowlist.join("\n")}
                onChange={(e) => set("allowlist", lines(e.target.value))}
                placeholder={"+1 800 555 0100\nsupport@yourcompany.com"}
              />
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Employees and files</CardTitle>
          <div className="space-y-3 text-sm">
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={policy.allowOverride} onChange={(e) => set("allowOverride", e.target.checked)} />
              <span>
                <span className="font-medium">Let staff send the original after a warning</span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">Each time it happens it is reported as "sent anyway". Blocked items can never be sent.</span>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={policy.restorePlaceholders} onChange={(e) => set("restorePlaceholders", e.target.checked)} />
              <span>
                <span className="font-medium">Show real values in AI answers on the employee's screen</span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">The AI only ever sees placeholders; the swap back happens inside the browser.</span>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={policy.nameModel} onChange={(e) => set("nameModel", e.target.checked)} />
              <span>
                <span className="font-medium">Use the on device model for names and addresses</span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                  A small model (29 MB, shipped inside the extension) finds names the rules miss, such as a first name on its own, and street addresses written in unusual ways. It runs in each employee&apos;s browser; nothing is downloaded or sent. The &quot;Try it&quot; box here uses the rules only.
                </span>
              </span>
            </label>
            <fieldset className="pt-2">
              <legend className="mb-2 font-medium">File uploads to AI tools</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["scan", "Check files", "Text, CSV and code files, and the text inside PDF, Word, Excel and PowerPoint files, are scanned. Secret files are caught by name."],
                    ["allow", "Allow without checking", "Uploads are never stopped."],
                    ["block", "Block all uploads", "No file can be uploaded to an AI tool."],
                  ] as const
                ).map(([value, label, hint]) => (
                  <label key={value} className={`cursor-pointer rounded-lg border p-3 ${policy.fileUploads === value ? "border-indigo-500 ring-2 ring-indigo-500/20" : "border-zinc-200 dark:border-zinc-700"}`}>
                    <input type="radio" name="uploads" className="sr-only" checked={policy.fileUploads === value} onChange={() => set("fileUploads", value)} />
                    <span className="font-semibold">{label}</span>
                    <span className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </Card>

        <Card>
          <CardTitle hint="Protection runs on these sites. Untick one to stop checking it.">AI sites</CardTitle>
          <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(AI_SITES).map(([host, name]) => (
              <label key={host} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-indigo-600"
                  checked={policy.sites.includes(host)}
                  onChange={(e) => set("sites", e.target.checked ? [...policy.sites, host] : policy.sites.filter((s) => s !== host))}
                />
                {name} <span className="text-xs text-zinc-400">{host}</span>
              </label>
            ))}
          </div>
        </Card>
      </div>

      <div className="space-y-6 xl:sticky xl:top-6 xl:self-start">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Version {version}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {demo ? "Demo: try any change, nothing is saved." : dirty ? "You have unsaved changes." : "Saved."}
              </p>
            </div>
            <button type="submit" disabled={demo || pending || !dirty} className={buttonClass.primary} title={demo ? "Saving is turned off in the demo" : undefined}>
              {demo ? "Saving is off in the demo" : pending ? "Saving…" : `Save as version ${version + 1}`}
            </button>
          </div>
          {state?.error ? (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          ) : state?.ok ? (
            <p role="status" className="mt-3 text-sm text-green-700 dark:text-green-400">
              Saved. Browsers will use version {state.version} within 15 minutes.
            </p>
          ) : null}
          {history.length ? (
            <ul className="mt-4 space-y-1 border-t border-zinc-100 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              {history.map((h) => (
                <li key={h.version}>
                  v{h.version} · {new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC {h.by ? `· ${h.by}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>

        <Card>
          <CardTitle hint="Runs in this page with the unsaved policy. Nothing is sent anywhere.">Try it</CardTitle>
          <textarea
            aria-label="Sample text"
            rows={6}
            className={`${inputClass} font-mono text-xs`}
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            placeholder="Paste a prompt an employee might write…"
          />
          {test ? (
            <div className="mt-3 space-y-2 text-sm">
              <p className="font-medium">
                {{ allow: "Nothing found.", redact: "Replaced automatically.", warn: "The employee is asked first.", block: "Blocked." }[test.ev.decision]}
              </p>
              {test.ev.findings.length ? (
                <ul className="text-xs text-zinc-600 dark:text-zinc-400">
                  {test.ev.findings.map((f, i) => (
                    <li key={i}>
                      {f.detail} <span className="text-zinc-400">({Math.round(f.confidence * 100)}% sure)</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">What the AI would receive</p>
              <pre className="max-h-48 overflow-auto rounded-lg bg-zinc-50 p-2 text-xs whitespace-pre-wrap dark:bg-zinc-950">{test.redacted}</pre>
            </div>
          ) : null}
        </Card>
      </div>
    </form>
  );
}
