// The checkpoints: paste, drop, file upload and send. Each listener runs in the
// capture phase on window, so it sees the event before the AI site does and
// can stop it. Scanning text is synchronous (the detector is plain code), so a
// clean paste is never touched. Only when something is found is the event
// stopped and handled: redacted, or shown to the employee to decide.
//
// Files are read asynchronously, so a file event is always held while it is
// scanned, then handed to the site again (or not).
//
// Failure mode is closed: if anything goes wrong while handling a stopped
// event, nothing is pasted or uploaded.
import {
  DETECTORS,
  MAX_SCAN_BYTES,
  checkFileName,
  decide,
  evaluate,
  isScannableTextFile,
  type Evaluation,
  type Finding,
  type Policy,
} from "@aileakguard/detector";
import type { EventInput, Request, ResponseMap } from "../shared/protocol";
import { editorFrom, getText, insertText, replaceAll, restoreSelection, saveSelection, type Editor } from "./editor";
import { askUser, isOurUi, notify, type Channel } from "./ui";

export interface GuardContext {
  /** Hostname without www, e.g. chatgpt.com. */
  host: string;
  policy: () => Policy;
  /** Is protection on for this site under the current policy? */
  active: () => boolean;
  send: <R extends Request>(req: R) => Promise<ResponseMap[R["type"]]>;
}

const stop = (e: Event) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const SEND_LABEL = /\b(?:send|submit|ask)\b|إرسال|ارسال/i;

export function installGuard(ctx: GuardContext) {
  /** Events we dispatch ourselves, which our listeners must let through. */
  const ours = new WeakSet<Event>();
  /** Values the employee chose to send as is, in this tab, so they aren't asked twice. */
  const allowed = new Set<string>();
  /** File inputs whose selection is being scanned right now. */
  const scanningInputs = new WeakSet<HTMLInputElement>();
  let lastEditor: Editor | null = null;
  let busy = false;

  const withoutAllowed = (ev: Evaluation): Evaluation =>
    allowed.size ? decide(ev.findings.filter((f) => !allowed.has(f.value)), ctx.policy()) : ev;

  const report = (event: Omit<EventInput, "kind" | "site">) =>
    void ctx.send({ type: "event", event: { kind: "detection", site: ctx.host, ...event } }).catch(() => {});

  const falseAlarm = (ev: Evaluation, channel: Channel) => () =>
    void ctx.send({ type: "event", event: { kind: "false_alarm", site: ctx.host, channel, counts: ev.counts } }).catch(() => {});

  async function redactText(text: string, findings: Finding[]) {
    const res = await ctx.send({ type: "redact", host: ctx.host, text, findings });
    if (!res || typeof (res as { text?: unknown }).text !== "string") throw new Error("redaction failed");
    return res;
  }

  function failed() {
    notify("AI Leak Guard couldn't finish checking this, so nothing was added. Please try again.");
  }

  /** Decide what happens to text that was stopped (a paste, a dropped selection, or a message about to be sent). */
  async function resolveText(ev: Evaluation, text: string, channel: Channel, put: (t: string) => void) {
    const sending = channel === "submit";
    const policy = ctx.policy();
    busy = true;
    try {
      if (ev.decision === "redact") {
        const r = await redactText(text, ev.findings);
        put(r.text);
        notify(
          `Replaced ${plural(r.replaced, "sensitive item")} with placeholders.${sending ? " Press send again to send." : ""} The answer will show the real values on your screen only.`,
          { onFalseAlarm: falseAlarm(ev, channel) },
        );
        report({ channel, decision: "redact", outcome: "auto_redacted", counts: ev.counts });
        return;
      }
      const blocked = ev.decision === "block";
      const choice = await askUser({
        channel,
        blocked,
        findings: ev.findings,
        canRedact: ev.canRedact,
        allowOriginal: !blocked && policy.allowOverride,
        onFalseAlarm: falseAlarm(ev, channel),
      });
      if (choice === "redact") {
        const r = await redactText(text, ev.findings);
        put(r.text);
        if (sending) notify("Placeholders are in. Press send again to send.");
        report({ channel, decision: ev.decision, outcome: "redacted", counts: ev.counts });
      } else if (choice === "original") {
        for (const f of ev.findings) allowed.add(f.value);
        put(text);
        if (sending) notify("Press send again to send your message as is.");
        report({ channel, decision: ev.decision, outcome: "sent_anyway", counts: ev.counts });
      } else {
        report({ channel, decision: ev.decision, outcome: blocked ? "blocked" : "cancelled", counts: ev.counts });
      }
    } catch {
      failed();
    } finally {
      busy = false;
    }
  }

  interface ScannedFile {
    file: File;
    text: string | null;
    ev: Evaluation;
  }

  async function scanFile(file: File, policy: Policy): Promise<ScannedFile> {
    const named = checkFileName(file.name);
    const extra = named ? [named] : [];
    if (isScannableTextFile(file.name, file.type) && file.size <= MAX_SCAN_BYTES) {
      const text = await file.text();
      return { file, text, ev: evaluate(text, policy, extra) };
    }
    return { file, text: null, ev: decide(extra.filter((f) => f.confidence >= policy.minConfidence), policy) };
  }

  /** Scan files, then hand them (or redacted copies) to `deliver`, or call `cancel`. */
  async function resolveFiles(files: File[], channel: Channel, deliver: (files: File[]) => void, cancel: () => void) {
    const policy = ctx.policy();
    busy = true;
    try {
      if (policy.fileUploads === "block") {
        await askUser({
          channel,
          blocked: true,
          findings: [],
          canRedact: false,
          allowOriginal: false,
          message: "Your company has turned off file uploads to AI tools.",
        });
        report({ channel, decision: "block", outcome: "blocked", counts: {} });
        cancel();
        return;
      }
      const scanned = await Promise.all(files.map((f) => scanFile(f, policy)));
      const all = scanned.flatMap((s) => s.ev.findings);
      const ev = decide(all, policy);
      if (ev.decision === "allow") return deliver(files);

      const redactFiles = () =>
        Promise.all(
          scanned.map(async ({ file, text, ev: fileEv }) => {
            const inside = fileEv.findings.filter((f) => f.detector !== "secret_file" && DETECTORS[f.detector].redactable);
            if (text === null || !inside.length) return file;
            const r = await redactText(text, inside);
            return new File([r.text], file.name, { type: file.type || "text/plain", lastModified: Date.now() });
          }),
        );

      if (ev.decision === "redact") {
        deliver(await redactFiles());
        notify(`Replaced ${plural(all.length, "sensitive item")} in the file with placeholders before uploading.`, {
          onFalseAlarm: falseAlarm(ev, channel),
        });
        report({ channel, decision: "redact", outcome: "auto_redacted", counts: ev.counts });
        return;
      }

      const blocked = ev.decision === "block";
      const choice = await askUser({
        channel,
        blocked,
        findings: all,
        canRedact: ev.canRedact,
        allowOriginal: !blocked && policy.allowOverride,
        subject: files.length === 1 ? `"${files[0]!.name}"` : `${files.length} files`,
        onFalseAlarm: falseAlarm(ev, channel),
      });
      if (choice === "redact") {
        deliver(await redactFiles());
        report({ channel, decision: ev.decision, outcome: "redacted", counts: ev.counts });
      } else if (choice === "original") {
        deliver(files);
        report({ channel, decision: ev.decision, outcome: "sent_anyway", counts: ev.counts });
      } else {
        cancel();
        report({ channel, decision: ev.decision, outcome: blocked ? "blocked" : "cancelled", counts: ev.counts });
      }
    } catch {
      cancel();
      failed();
    } finally {
      busy = false;
    }
  }

  const fileList = (files: File[]) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    return dt;
  };

  // ---- paste ----
  function onPaste(e: ClipboardEvent) {
    if (ours.has(e) || !ctx.active()) return;
    const editor = editorFrom(e.target);
    if (!editor || isOurUi(editor) || !e.clipboardData) return;
    if (busy) return stop(e);
    const files = [...e.clipboardData.files];
    if (files.length) {
      if (ctx.policy().fileUploads === "allow") return;
      stop(e);
      const saved = saveSelection(editor);
      void resolveFiles(
        files,
        "upload",
        (out) => {
          restoreSelection(saved);
          const paste = new ClipboardEvent("paste", { clipboardData: fileList(out), bubbles: true, cancelable: true, composed: true });
          ours.add(paste);
          editor.dispatchEvent(paste);
        },
        () => {},
      );
      return;
    }
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    const ev = withoutAllowed(evaluate(text, ctx.policy()));
    if (ev.decision === "allow") return;
    stop(e);
    const saved = saveSelection(editor);
    void resolveText(ev, text, "paste", (t) => {
      restoreSelection(saved);
      insertText(editor, t, ours);
    });
  }

  // ---- drag and drop (files, or a text selection) ----
  function onDrop(e: DragEvent) {
    if (ours.has(e) || !ctx.active() || isOurUi(e.target as Node) || !e.dataTransfer) return;
    if (busy) return stop(e);
    const target = e.target as Element;
    const files = [...e.dataTransfer.files];
    const init: DragEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: e.clientX,
      clientY: e.clientY,
      screenX: e.screenX,
      screenY: e.screenY,
    };
    if (files.length) {
      if (ctx.policy().fileUploads === "allow") return;
      stop(e);
      void resolveFiles(
        files,
        "drop",
        (out) => {
          const drop = new DragEvent("drop", { ...init, dataTransfer: fileList(out) });
          ours.add(drop);
          target.dispatchEvent(drop);
        },
        () => {
          // Let the site hide its "drop files here" overlay.
          const leave = new DragEvent("dragleave", { ...init, dataTransfer: new DataTransfer() });
          ours.add(leave);
          target.dispatchEvent(leave);
        },
      );
      return;
    }
    const text = e.dataTransfer.getData("text/plain");
    const editor = editorFrom(e.target);
    if (!text || !editor) return;
    const ev = withoutAllowed(evaluate(text, ctx.policy()));
    if (ev.decision === "allow") return;
    stop(e);
    void resolveText(ev, text, "paste", (t) => insertText(editor, t, ours));
  }

  // ---- file picker ----
  function onFileInput(e: Event) {
    const input = e.target;
    if (ours.has(e) || !(input instanceof HTMLInputElement) || input.type !== "file" || !ctx.active()) return;
    if (!input.files?.length || ctx.policy().fileUploads === "allow") return;
    stop(e);
    // Browsers fire "input" then "change" for one selection: handle it once.
    if (scanningInputs.has(input)) return;
    scanningInputs.add(input);
    void resolveFiles(
      [...input.files],
      "upload",
      (out) => {
        scanningInputs.delete(input);
        input.files = fileList(out).files;
        for (const type of ["input", "change"]) {
          const ev = new Event(type, { bubbles: true, composed: true });
          ours.add(ev);
          input.dispatchEvent(ev);
        }
      },
      () => {
        scanningInputs.delete(input);
        input.value = "";
      },
    );
  }

  // ---- send (Enter key or send button) ----
  function checkBeforeSend(e: Event, editor: Editor) {
    const text = getText(editor);
    if (!text.trim()) return;
    const ev = withoutAllowed(evaluate(text, ctx.policy()));
    if (ev.decision === "allow") return;
    stop(e);
    void resolveText(ev, text, "submit", (t) => {
      if (t === text) return;
      replaceAll(editor, t, ours);
      // Editors can handle inserted text their own way. If the box doesn't now hold
      // exactly the safe text, say so before the employee sends anything.
      const want = t.replace(/\s+/g, " ").trim();
      requestAnimationFrame(() => {
        if (getText(editor).replace(/\s+/g, " ").trim() !== want) {
          notify("AI Leak Guard couldn't update your message as expected. Check the text in the box before sending.", { seconds: 15 });
        }
      });
    });
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    if (ours.has(e) || !ctx.active()) return;
    const editor = editorFrom(e.target);
    if (!editor || isOurUi(editor)) return;
    if (busy) return stop(e);
    checkBeforeSend(e, editor);
  }

  function sendButtonFrom(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    const btn = target.closest<HTMLElement>('button, [role="button"]');
    if (!btn || isOurUi(btn)) return null;
    const label = [btn.getAttribute("aria-label"), btn.getAttribute("data-testid"), btn.getAttribute("title"), btn.textContent]
      .filter(Boolean)
      .join(" ");
    return SEND_LABEL.test(label) || btn.getAttribute("type") === "submit" ? btn : null;
  }

  function composerFor(btn: HTMLElement): Editor | null {
    const inForm = btn.closest("form")?.querySelector('textarea, [contenteditable="true"], [contenteditable=""]');
    if (inForm) return editorFrom(inForm);
    return lastEditor?.isConnected ? lastEditor : null;
  }

  function onClick(e: MouseEvent) {
    if (ours.has(e) || !ctx.active()) return;
    const btn = sendButtonFrom(e.target);
    if (!btn) return;
    const editor = composerFor(btn);
    if (!editor) return;
    if (busy) return stop(e);
    checkBeforeSend(e, editor);
  }

  function onFocusIn(e: FocusEvent) {
    const editor = editorFrom(e.target);
    if (editor && !isOurUi(editor)) lastEditor = editor;
  }

  const opts = { capture: true };
  window.addEventListener("paste", onPaste, opts);
  window.addEventListener("drop", onDrop, opts);
  window.addEventListener("input", onFileInput, opts);
  window.addEventListener("change", onFileInput, opts);
  window.addEventListener("keydown", onKeydown, opts);
  window.addEventListener("click", onClick, opts);
  window.addEventListener("focusin", onFocusIn, opts);

  return () => {
    window.removeEventListener("paste", onPaste, opts);
    window.removeEventListener("drop", onDrop, opts);
    window.removeEventListener("input", onFileInput, opts);
    window.removeEventListener("change", onFileInput, opts);
    window.removeEventListener("keydown", onKeydown, opts);
    window.removeEventListener("click", onClick, opts);
    window.removeEventListener("focusin", onFocusIn, opts);
  };
}
