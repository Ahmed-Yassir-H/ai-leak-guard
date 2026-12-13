"use client";
import { useActionState, useState } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import { inviteAction, removeAdminAction, requireMfaAction } from "./actions";

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteAction, undefined);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <label htmlFor="invite-email" className="mb-1 block text-sm font-medium">
            Email address
          </label>
          <input id="invite-email" name="email" type="email" required autoComplete="off" className={inputClass} />
        </div>
        <button type="submit" disabled={pending} className={buttonClass.primary}>
          {pending ? "Creating…" : "Create invite link"}
        </button>
      </form>
      {state?.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {state.error}
        </p>
      ) : null}
      {state?.link ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-900 dark:bg-indigo-950/40">
          <p>
            Send this link to <b>{state.email}</b>. It works once and expires in 7 days. Anyone with the link can create this admin account, so send it privately.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1 font-mono text-xs dark:bg-zinc-900">{state.link}</code>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={async () => {
                await navigator.clipboard?.writeText(state.link!);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Two clicks: "Remove", then "Remove for good", so one stray click can't remove anyone. */
export function RemoveAdmin({ adminId, email }: { adminId: string; email: string }) {
  const [sure, setSure] = useState(false);
  const [state, action, pending] = useActionState(removeAdminAction, undefined);
  if (!sure) {
    return (
      <button type="button" className="text-sm text-red-700 hover:underline dark:text-red-400" onClick={() => setSure(true)}>
        Remove
      </button>
    );
  }
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="adminId" value={adminId} />
      <button type="submit" disabled={pending} className={buttonClass.danger} aria-label={`Remove ${email} for good`}>
        {pending ? "Removing…" : "Remove for good"}
      </button>
      <button type="button" className="text-sm text-zinc-500 hover:underline" onClick={() => setSure(false)}>
        Cancel
      </button>
      {state?.error ? <span className="text-sm text-red-700 dark:text-red-400">{state.error}</span> : null}
    </form>
  );
}

export function RequireMfaSwitch({ on }: { on: boolean }) {
  const [state, action, pending] = useActionState(requireMfaAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="on" value={on ? "false" : "true"} />
      <p className="text-sm">
        {on
          ? "Every admin must use two step sign in. Admins who haven't set it up can only open their account page until they do."
          : "Each admin decides for themselves. Turn this on to make every admin set up two step sign in before they can use the dashboard."}
      </p>
      {state?.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={on ? buttonClass.secondary : buttonClass.primary}>
        {pending ? "Saving…" : on ? "Stop requiring it" : "Require two step sign in for every admin"}
      </button>
    </form>
  );
}
