"use client";
import { useActionState } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import { changePasswordAction } from "./actions";

export function PasswordForm({ minLength }: { minLength: number }) {
  const [state, action, pending] = useActionState(changePasswordAction, undefined);
  return (
    <form action={action} className="max-w-sm space-y-4">
      <div>
        <label htmlFor="current" className="mb-1 block text-sm font-medium">
          Current password
        </label>
        <input id="current" name="current" type="password" required autoComplete="current-password" className={inputClass} />
      </div>
      <div>
        <label htmlFor="next" className="mb-1 block text-sm font-medium">
          New password
        </label>
        <input id="next" name="next" type="password" required minLength={minLength} autoComplete="new-password" className={inputClass} />
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">At least {minLength} characters. A short sentence works well.</p>
      </div>
      {state?.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {state.error}
        </p>
      ) : null}
      {state?.done ? <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Password changed. Your other browsers were signed out.</p> : null}
      <button type="submit" disabled={pending} className={buttonClass.secondary}>
        {pending ? "Changing…" : "Change password"}
      </button>
    </form>
  );
}
