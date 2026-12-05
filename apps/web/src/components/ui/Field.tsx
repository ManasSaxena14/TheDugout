import { type ComponentProps, type ReactNode, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

interface FieldShellProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (ids: { inputId: string; describedBy: string | undefined }) => ReactNode;
}

function FieldShell({ label, hint, error, children }: FieldShellProps) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="tag text-mist">
        {label}
      </label>
      {children({ inputId, describedBy })}
      {error ? (
        <p id={errorId} className="text-small font-medium text-flare">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-small text-haze">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const control = (error?: string) =>
  cn(
    'h-13 w-full rounded-control bg-pit px-4 text-lead text-chalk placeholder:text-smoke',
    'shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] transition-shadow duration-150',
    'hover:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.28)]',
    'focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle),0_0_0_4px_rgb(255_61_90/0.14)] focus-visible:outline-none',
    'disabled:cursor-not-allowed disabled:text-haze',
    error && 'shadow-[inset_0_0_0_2px_var(--color-flare)]',
  );

interface TextFieldProps extends ComponentProps<'input'> {
  label: string;
  hint?: ReactNode;
  error?: string;
}

export function TextField({ label, hint, error, className, ...props }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {({ inputId, describedBy }) => (
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(control(error), className)}
          {...props}
        />
      )}
    </FieldShell>
  );
}

interface SelectFieldProps extends ComponentProps<'select'> {
  label: string;
  hint?: ReactNode;
  error?: string;
}

export function SelectField({
  label,
  hint,
  error,
  className,
  children,
  ...props
}: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {({ inputId, describedBy }) => (
        <div className="relative">
          <select
            id={inputId}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={cn(control(error), 'appearance-none pr-11 text-body', className)}
            {...props}
          >
            {children}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-mist"
          />
        </div>
      )}
    </FieldShell>
  );
}
