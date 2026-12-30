import {
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from "react";

interface Texts {
  label: string;
  hint?: string;
  error?: string | false | null;
}

type Props = Texts &
  (
    | ({ kind?: "input" } & InputHTMLAttributes<HTMLInputElement>)
    | ({ kind: "multiline" } & TextareaHTMLAttributes<HTMLTextAreaElement>)
    | ({ kind: "select" } & SelectHTMLAttributes<HTMLSelectElement>)
  );

export function FormField({ label, hint, error, kind, ...control }: Props) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const linked = {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined,
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {kind === "multiline" ? (
        <textarea {...(control as TextareaHTMLAttributes<HTMLTextAreaElement>)} {...linked} />
      ) : kind === "select" ? (
        <select {...(control as SelectHTMLAttributes<HTMLSelectElement>)} {...linked} />
      ) : (
        <input {...(control as InputHTMLAttributes<HTMLInputElement>)} {...linked} />
      )}
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
