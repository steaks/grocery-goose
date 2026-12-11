import type { ComponentProps } from "react";

/** A labelled text box, with an optional line of help. Read it from the form by its `name`. */
export function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & ComponentProps<"input">) {
  return (
    <label className="field">
      {label}
      {hint && <small className="field-hint">{hint}</small>}
      <input autoComplete="off" maxLength={200} {...input} />
    </label>
  );
}

export const readForm = (form: HTMLFormElement) => {
  const data = new FormData(form);
  return (name: string) => String(data.get(name) ?? "").trim();
};
