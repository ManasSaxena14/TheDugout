import { useRef } from 'react';
import { cn } from '../../lib/cn';

// Six boxes that behave like one field: type, paste or backspace across them
export function CodeInput({
  value,
  onChange,
  error,
  label = 'Six-digit code',
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  label?: string;
}) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, index) => value[index] ?? '');

  const setFrom = (index: number, text: string) => {
    const clean = text.replace(/\D/g, '');
    if (!clean) return;
    const nextValue = (value.slice(0, index) + clean).slice(0, 6);
    onChange(nextValue);
    inputs.current[Math.min(nextValue.length, 5)]?.focus();
  };

  return (
    <fieldset>
      <legend className="tag mb-3 text-mist">{label}</legend>
      <div className="grid grid-cols-6 gap-2">
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(element) => {
              inputs.current[index] = element;
            }}
            aria-label={`Digit ${index + 1}`}
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={6}
            value={digit}
            onChange={(event) => setFrom(index, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Backspace' && !digit && index > 0) {
                onChange(value.slice(0, index - 1));
                inputs.current[index - 1]?.focus();
              } else if (event.key === 'Backspace') {
                onChange(value.slice(0, index));
              }
            }}
            className={cn(
              'shout h-16 w-full rounded-control bg-pit text-center text-h2 text-paddle tabular',
              'shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none',
              error && 'shadow-[inset_0_0_0_2px_var(--color-flare)]',
            )}
          />
        ))}
      </div>
      {error && <p className="mt-2 text-small font-medium text-flare">{error}</p>}
    </fieldset>
  );
}
