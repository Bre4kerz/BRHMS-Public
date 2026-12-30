import { ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, useId } from "react";

interface WrapperProps {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}

function Field({ label, hint, error, children }: WrapperProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-text">{label}</label>
      {children(id, describedBy)}
      {hint ? <p id={hintId} className="text-xs text-text-muted">{hint}</p> : null}
      {error ? <p id={errorId} role="alert" className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}

const controlClass =
  "rounded-md border border-border-input/70 bg-bg/55 px-3 py-2 text-sm text-text transition-colors focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: string;
  error?: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}

export function SelectField({ label, hint, error, options, placeholder, ...rest }: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => (
        <select id={id} aria-describedby={describedBy} className={controlClass} {...rest}>
          <option value="">{placeholder ?? "Seleccione..."}</option>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

interface TextProps {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

export function TextField({ label, hint, error, value, onChange, type = "text", required, disabled, className = "" }: TextProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => (
        <input
          id={id}
          type={type}
          value={value}
          required={required}
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className={`${controlClass} disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
        />
      )}
    </Field>
  );
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function TextAreaField({ label, hint, error, ...rest }: TextAreaProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => (
        <textarea id={id} aria-describedby={describedBy} rows={4} className={controlClass} {...rest} />
      )}
    </Field>
  );
}

interface FileProps {
  label: string;
  hint?: string;
  error?: string;
  accept?: string;
  onChange: (file: File | null) => void;
}

export function FileField({ label, hint, error, accept, onChange }: FileProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => (
        <input
          id={id}
          type="file"
          accept={accept}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.files?.[0] ?? null)}
          className="w-full min-w-0 text-sm text-text file:mr-3 file:rounded-sm file:border-0 file:bg-bg file:px-3 file:py-1.5 file:text-sm"
        />
      )}
    </Field>
  );
}
