"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/auth-actions";
import { buttonClass, inputClass } from "./ui";

type Field = {
  name: string;
  label: string;
  type: string;
  autoComplete: string;
  hint?: string;
  minLength?: number;
  inputMode?: "numeric" | "text";
  defaultValue?: string;
  readOnly?: boolean;
};

export function AuthForm({
  action,
  fields,
  submit,
  extra,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  fields: Field[];
  submit: string;
  /** Shown above the submit button, e.g. a checkbox. */
  extra?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-4">
      {fields.map((f) => (
        <div key={f.name}>
          <label htmlFor={f.name} className="mb-1 block text-sm font-medium">
            {f.label}
          </label>
          <input
            id={f.name}
            name={f.name}
            type={f.type}
            autoComplete={f.autoComplete}
            required
            minLength={f.minLength}
            inputMode={f.inputMode}
            readOnly={f.readOnly}
            defaultValue={f.defaultValue ?? (f.name === "email" ? state?.email : undefined)}
            className={inputClass}
          />
          {f.hint ? <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{f.hint}</p> : null}
        </div>
      ))}
      {state?.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {state.error}
        </p>
      ) : null}
      {extra}
      <button type="submit" disabled={pending} className={`${buttonClass.primary} w-full`}>
        {pending ? "Please wait…" : submit}
      </button>
    </form>
  );
}
