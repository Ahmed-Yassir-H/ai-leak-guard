"use client";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { rotateKeyAction } from "./actions";

export function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-950">
          {shown ? value : "•".repeat(Math.min(32, value.length))}
        </code>
        {secret ? (
          <button type="button" className={buttonClass.secondary} onClick={() => setShown((s) => !s)}>
            {shown ? "Hide" : "Show"}
          </button>
        ) : null}
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

export function RotateKey() {
  return (
    <form
      action={rotateKeyAction}
      onSubmit={(e) => {
        if (!confirm("Replace the key? Browsers using the old key stop getting policy updates and stop reporting until they get the new one.")) e.preventDefault();
      }}
    >
      <button type="submit" className={buttonClass.danger}>
        Replace key
      </button>
    </form>
  );
}
