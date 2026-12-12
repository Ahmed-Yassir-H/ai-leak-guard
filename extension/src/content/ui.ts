// The warning dialog and the small notice ("toast"), drawn inside a closed
// shadow root so the AI site's styles can't change them and its scripts can't
// read them.
import { DETECTORS, maskValue, type DetectorId, type Finding } from "@aileakguard/detector";

export type Choice = "redact" | "original" | "cancel";
export type Channel = "paste" | "drop" | "upload" | "submit";

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.layer { position: fixed; inset: 0; z-index: 2147483647; font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
.backdrop { position: fixed; inset: 0; background: rgb(15 23 42 / 0.45); display: grid; place-items: center; padding: 16px; animation: fade .12s ease-out; }
.card { width: min(460px, 100%); max-height: calc(100vh - 32px); overflow: auto; background: #fff; border-radius: 14px; box-shadow: 0 20px 50px rgb(15 23 42 / .3); padding: 20px; animation: rise .16s ease-out; }
.head { display: flex; gap: 12px; align-items: flex-start; }
.badge { flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; }
.badge svg { width: 20px; height: 20px; }
.warn .badge { background: #fef3c7; color: #b45309; }
.block .badge { background: #fee2e2; color: #b91c1c; }
h2 { margin: 0; font-size: 16px; font-weight: 650; }
.sub { margin: 2px 0 0; color: #475569; }
ul { list-style: none; margin: 14px 0 0; padding: 0; border: 1px solid #e2e8f0; border-radius: 10px; }
li { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 9px 12px; }
li + li { border-top: 1px solid #e2e8f0; }
.kind { font-weight: 600; }
.count { color: #64748b; font-size: 12px; align-self: center; }
.preview { grid-column: 1 / -1; font: 12px ui-monospace, SFMono-Regular, Consolas, monospace; color: #475569; overflow-wrap: anywhere; }
.hint { margin: 12px 0 0; color: #475569; font-size: 13px; }
.hint code { font: 12px ui-monospace, Consolas, monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
.actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 18px; }
button { font: inherit; border-radius: 9px; padding: 8px 14px; cursor: pointer; border: 1px solid transparent; }
button:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.primary { background: #4f46e5; color: #fff; font-weight: 600; }
.primary:hover { background: #4338ca; }
.secondary { background: #fff; border-color: #cbd5e1; color: #0f172a; }
.secondary:hover { background: #f8fafc; }
.ghost { background: transparent; color: #475569; }
.ghost:hover { background: #f1f5f9; }
.foot { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; gap: 8px; }
.brand { color: #94a3b8; font-size: 12px; }
.link { background: none; border: 0; padding: 0; color: #4f46e5; font-size: 12px; text-decoration: underline; cursor: pointer; }
.toast { position: fixed; right: 16px; bottom: 16px; width: min(380px, calc(100vw - 32px)); background: #0f172a; color: #f8fafc; border-radius: 12px; padding: 12px 14px; box-shadow: 0 12px 30px rgb(15 23 42 / .35); display: flex; gap: 10px; align-items: flex-start; animation: rise .16s ease-out; pointer-events: auto; }
.toast svg { flex: none; width: 18px; height: 18px; margin-top: 1px; color: #a5b4fc; }
.toast .link { color: #c7d2fe; }
.toast .close { margin-left: auto; background: none; color: #94a3b8; padding: 0 2px; line-height: 1; font-size: 18px; }
.toast p { margin: 0; }
.toast .meta { margin-top: 4px; display: flex; gap: 12px; }
@keyframes fade { from { opacity: 0 } }
@keyframes rise { from { opacity: 0; transform: translateY(6px) } }
@media (prefers-reduced-motion: reduce) { .backdrop, .card, .toast { animation: none; } }
@media (prefers-color-scheme: dark) {
  .layer { color: #e2e8f0; }
  .card { background: #1e293b; }
  .sub, .hint, .preview { color: #94a3b8; }
  ul, li + li { border-color: #334155; }
  .hint code { background: #0f172a; }
  .secondary { background: #1e293b; border-color: #475569; color: #e2e8f0; }
  .secondary:hover { background: #273449; }
  .ghost { color: #cbd5e1; }
  .ghost:hover { background: #273449; }
  .link { color: #a5b4fc; }
  .warn .badge { background: #422006; color: #fbbf24; }
  .block .badge { background: #450a0a; color: #f87171; }
}
`;

const SHIELD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`;
const LOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;

let root: ShadowRoot | null = null;
let layer: HTMLDivElement | null = null;

function mount(): { root: ShadowRoot; layer: HTMLDivElement } {
  if (root && layer && layer.isConnected) return { root, layer };
  const host = document.createElement("ai-leak-guard");
  host.setAttribute("data-ai-leak-guard", "");
  root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = CSS;
  layer = document.createElement("div");
  layer.className = "layer";
  layer.style.pointerEvents = "none";
  root.append(style, layer);
  document.documentElement.append(host);
  return { root, layer };
}

/** Our own UI host, so the answer restorer and the listeners can skip it. */
export const isOurUi = (node: Node | null) => !!node && node instanceof Element && node.closest("[data-ai-leak-guard]") !== null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export interface Group {
  detector: DetectorId;
  name: string;
  count: number;
  previews: string[];
}

/** Group findings by type for the dialog, with masked previews (never the full value). */
export function groupFindings(findings: Finding[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of findings) {
    const key = f.detector === "custom_term" ? `custom_term:${f.label}` : f.detector;
    const name = f.detector === "custom_term" ? `Company term (${f.label.toLowerCase().replace(/_/g, " ")})` : DETECTORS[f.detector].name;
    const g = groups.get(key) ?? { detector: f.detector, name, count: 0, previews: [] };
    g.count++;
    const preview = f.detector === "source_code" || f.detector === "private_key" || f.detector === "secret_file" ? f.detail : maskValue(f.value);
    if (g.previews.length < 3 && !g.previews.includes(preview)) g.previews.push(preview);
    groups.set(key, g);
  }
  return [...groups.values()];
}

function subtitle(opts: DialogOptions): string {
  if (opts.message) return opts.message;
  if (opts.channel === "paste") return "What you're pasting contains:";
  if (opts.channel === "submit") return "Your message contains:";
  return `${opts.subject ?? "The file"} contains:`;
}

export interface DialogOptions {
  channel: Channel;
  blocked: boolean;
  findings: Finding[];
  canRedact: boolean;
  allowOriginal: boolean;
  /** What is being checked, e.g. a file name in quotes or "3 files". */
  subject?: string;
  /** Replaces the line under the title (and the list is hidden when there are no findings). */
  message?: string;
  /** Replaces the title ("Blocked by your company's policy" / "This contains sensitive data"). */
  title?: string;
  /** An extra line above the buttons, e.g. why placeholders mean a text copy for a PDF. */
  note?: string;
  /** Button labels in place of "Use placeholders" and "Use original". */
  redactLabel?: string;
  originalLabel?: string;
  onFalseAlarm?: () => void;
}

/** Shows the warning and resolves with the employee's choice. */
export function askUser(opts: DialogOptions): Promise<Choice> {
  const { layer } = mount();
  layer.style.pointerEvents = "auto";
  return new Promise<Choice>((resolve) => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const title = opts.title ?? (opts.blocked ? "Blocked by your company's policy" : "This contains sensitive data");
    const sub = subtitle(opts);

    const list = el("ul");
    for (const g of groupFindings(opts.findings)) {
      list.append(
        el(
          "li",
          {},
          el("span", { className: "kind" }, g.name),
          el("span", { className: "count" }, g.count === 1 ? "1 found" : `${g.count} found`),
          el("span", { className: "preview" }, g.previews.join(", ")),
        ),
      );
    }

    const hint = el("p", { className: "hint" });
    if (opts.canRedact) {
      hint.append("Placeholders like ", el("code", {}, "[EMAIL_1]"), " keep your request useful. The answer will show the real values on your screen only.");
    } else if (opts.blocked && !opts.findings.length) {
      hint.append("If you need this for your work, ask your IT team.");
    } else if (opts.blocked) {
      hint.append("This can't be shared with AI tools. If you think that's wrong, report a false alarm below or ask your IT team.");
    } else {
      hint.append("Check that you're allowed to share this with an AI tool before you continue.");
    }
    if (opts.note) hint.append(el("span", { className: "note" }, ` ${opts.note}`));

    const done = (choice: Choice) => {
      backdrop.remove();
      layer.style.pointerEvents = "none";
      previouslyFocused?.focus?.({ preventScroll: true });
      resolve(choice);
    };

    const actions = el("div", { className: "actions" });
    const cancel = el("button", { className: "ghost", type: "button" }, "Cancel");
    cancel.addEventListener("click", () => done("cancel"));
    actions.append(cancel);
    if (opts.allowOriginal) {
      const original = el("button", { className: "secondary", type: "button" }, opts.originalLabel ?? (opts.channel === "submit" ? "Send as is" : "Use original"));
      original.addEventListener("click", () => done("original"));
      actions.append(original);
    }
    let primary: HTMLButtonElement = cancel;
    if (opts.canRedact) {
      primary = el("button", { className: "primary", type: "button" }, opts.redactLabel ?? "Use placeholders");
      primary.addEventListener("click", () => done("redact"));
      actions.append(primary);
    }

    const foot = el("div", { className: "foot" }, el("span", { className: "brand" }, "AI Leak Guard"));
    if (opts.onFalseAlarm) {
      const report = el("button", { className: "link", type: "button" }, "Not sensitive? Report a false alarm");
      report.addEventListener("click", () => {
        opts.onFalseAlarm?.();
        report.replaceWith(el("span", { className: "brand" }, "Thanks, your IT team will see this."));
      });
      foot.append(report);
    }

    const card = el(
      "div",
      { className: `card ${opts.blocked ? "block" : "warn"}` },
      el("div", { className: "head" }, Object.assign(el("span", { className: "badge" }), { innerHTML: SHIELD }), el("div", {}, el("h2", { id: "alg-title" }, title), el("p", { className: "sub", id: "alg-desc" }, sub))),
      ...(opts.findings.length ? [list] : []),
      hint,
      actions,
      foot,
    );
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "alg-title");
    card.setAttribute("aria-describedby", "alg-desc");

    const backdrop = el("div", { className: "backdrop" }, card);
    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) done("cancel");
    });
    // Keep keystrokes inside the dialog: the site must not react to Enter or Escape here.
    backdrop.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        done("cancel");
      } else if (e.key === "Tab") {
        const buttons = [...card.querySelectorAll("button")];
        const i = buttons.indexOf(e.composedPath()[0] as HTMLButtonElement);
        const next = buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length];
        e.preventDefault();
        next?.focus();
      }
    });
    for (const type of ["keyup", "keypress", "input", "paste"] as const) backdrop.addEventListener(type, (e) => e.stopPropagation());

    layer.append(backdrop);
    primary.focus();
  });
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A short notice in the corner that disappears by itself. */
/**
 * True when the extension was reloaded or updated after this page loaded: this script
 * is then cut off from it (chrome.runtime.id disappears) until the page is refreshed.
 */
export const extensionGone = () => typeof chrome !== "undefined" && !chrome.runtime?.id;
export const REFRESH_MESSAGE = "AI Leak Guard was updated. Refresh this page so it can keep checking your messages.";

export function notify(message: string, opts: { onFalseAlarm?: () => void; seconds?: number } = {}) {
  const { layer } = mount();
  layer.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const close = el("button", { className: "close", type: "button", ariaLabel: "Dismiss" }, "×");
  const meta = el("div", { className: "meta" });
  if (opts.onFalseAlarm) {
    const report = el("button", { className: "link", type: "button" }, "Report a false alarm");
    report.addEventListener("click", () => {
      opts.onFalseAlarm?.();
      report.replaceWith(el("span", {}, "Thanks for the feedback."));
    });
    meta.append(report);
  }
  const toast = el("div", { className: "toast", role: "status" }, Object.assign(el("span"), { innerHTML: LOCK }), el("div", {}, el("p", {}, message), meta), close);
  close.addEventListener("click", () => toast.remove());
  layer.append(toast);
  toastTimer = setTimeout(() => toast.remove(), (opts.seconds ?? 7) * 1000);
}
