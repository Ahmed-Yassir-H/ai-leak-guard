"use client";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import { confirmSetupAction, disableAction, startSetupAction, type SetupState } from "./actions";

function ErrorText({ children }: { children?: string }) {
  return children ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
      {children}
    </p>
  ) : null;
}

function CodeInput() {
  return (
    <div>
      <label htmlFor="code" className="mb-1 block text-sm font-medium">
        Code from your app
      </label>
      <input id="code" name="code" required autoComplete="one-time-code" inputMode="numeric" className={`${inputClass} max-w-48 font-mono tracking-widest`} />
    </div>
  );
}

/** Off: "Turn on", then scan the QR code, confirm with a code, and save the recovery codes. */
export function TurnOn({ available }: { available: boolean }) {
  const router = useRouter();
  // One state for the whole flow; each step's server action returns the next state.
  const [current, setCurrent] = useState<SetupState>({ stage: "idle" });
  const [busy, startTransition] = useTransition();
  const start = () => startTransition(async () => setCurrent(await startSetupAction()));
  const confirm = (form: FormData) => startTransition(async () => setCurrent(await confirmSetupAction(current, form)));

  if (current.stage === "done") {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Two step sign in is on. Your other browsers were signed out.</p>
        <p className="text-sm">
          Save these recovery codes somewhere safe, such as your password manager. Each one works once if you lose your phone. They are shown only now.
        </p>
        <ul className="grid max-w-sm grid-cols-2 gap-2 rounded-lg bg-zinc-100 p-3 font-mono text-sm dark:bg-zinc-800">
          {current.recoveryCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass.secondary} onClick={() => navigator.clipboard?.writeText(current.recoveryCodes.join("\n"))}>
            Copy codes
          </button>
          <button type="button" className={buttonClass.primary} onClick={() => router.refresh()}>
            I&apos;ve saved my codes
          </button>
        </div>
      </div>
    );
  }

  if (current.stage === "scan") {
    return (
      <form action={confirm} className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Open an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password and others work).</li>
          <li>Scan this QR code, or type the key by hand.</li>
          <li>Enter the 6 digit code the app shows.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawn on our server */}
          <img src={current.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg bg-white p-2" />
          <div className="text-sm">
            <p className="text-zinc-500 dark:text-zinc-400">Key for typing by hand</p>
            <p className="mt-1 font-mono break-all select-all">{current.manualKey.match(/.{1,4}/g)?.join(" ")}</p>
          </div>
        </div>
        <CodeInput />
        <ErrorText>{current.error}</ErrorText>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Checking…" : "Turn on"}
        </button>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <ErrorText>{current.error}</ErrorText>
      {available ? (
        <button type="button" disabled={busy} className={buttonClass.primary} onClick={start}>
          {busy ? "Please wait…" : "Set up two step sign in"}
        </button>
      ) : (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Not available yet: the server needs MFA_ENCRYPTION_KEY (32 characters or more) set first.</p>
      )}
    </div>
  );
}

/** On: turning it off needs a current code, so a stolen session alone can't do it. */
export function TurnOff() {
  const [state, action, pending] = useActionState(disableAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <CodeInput />
      <ErrorText>{state?.error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.danger}>
        {pending ? "Checking…" : "Turn off two step sign in"}
      </button>
    </form>
  );
}
