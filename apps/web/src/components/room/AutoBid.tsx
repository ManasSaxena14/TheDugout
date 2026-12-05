import { useMoney } from '../../lib/money';
import { Bot, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { cn } from '../../lib/cn';

interface AutoBidProps {
  // The ceiling armed for this lot, if any
  current: number | null;
  // A ceiling the price has already gone past, so the owner can set a higher one
  spent: number | null;
  minimum: number;
  disabled: boolean;
  onSet: (max: number | null) => Promise<string | null>;
}

// Proxy bidding: the server answers every rival bid for this team, one step at a time, up to the
// ceiling. Only this team ever sees the number.
// Gives the keyboard back to the room, so Space and B bid again straight after arming
const releaseFocus = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

export function AutoBid({ current, spent, minimum, disabled, onSet }: AutoBidProps) {
  const { format: money, units } = useMoney();
  const unit = units.large;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const max = Math.round(Number(value) * unit.value);
    if (!value.trim() || !Number.isFinite(max) || max < minimum) {
      setError(`Set at least ${money(minimum)}`);
      return;
    }
    setSaving(true);
    const failed = await onSet(max);
    setError(failed);
    setSaving(false);
    if (!failed) {
      setValue('');
      releaseFocus();
    }
  }

  async function clear() {
    setSaving(true);
    setError(await onSet(null));
    setSaving(false);
    releaseFocus();
  }

  return (
    <div className="rounded-card bg-deck p-3 shadow-[inset_0_0_0_1px_var(--color-rail)]">
      {current !== null ? (
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-small">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-paddle/15 text-paddle">
              <Bot className="size-4" aria-hidden />
            </span>
            <span className="truncate text-mist">
              Auto-bidding up to{' '}
              <span className="font-semibold text-chalk tabular">{money(current)}</span>
            </span>
          </span>
          <button
            type="button"
            onClick={() => void clear()}
            disabled={saving}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-control px-3 text-small font-semibold text-haze transition-colors hover:bg-stand hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle disabled:opacity-50"
          >
            <X className="size-4" aria-hidden /> Stop
          </button>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          className="flex items-center gap-2"
        >
          <label
            htmlFor="auto-bid"
            className="flex shrink-0 items-center gap-2 text-small text-mist"
          >
            <Bot className="size-4 text-paddle" aria-hidden />
            <span className="max-sm:sr-only">Auto-bid to</span>
          </label>
          <div className="relative min-w-0 flex-1">
            <input
              id="auto-bid"
              inputMode="decimal"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
              placeholder={`${Number((minimum / unit.value).toFixed(2))}`}
              disabled={disabled}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'auto-bid-error' : undefined}
              className={cn(
                'h-10 w-full rounded-control bg-pit pr-10 pl-3 text-body text-chalk tabular placeholder:text-smoke',
                'shadow-[inset_0_0_0_1px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none',
                'disabled:opacity-50',
              )}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-small text-haze">
              {unit.label}
            </span>
          </div>
          <button
            type="submit"
            disabled={disabled || saving}
            className="h-10 shrink-0 rounded-control bg-chalk px-4 text-small font-bold text-void transition-[filter,transform,translate,scale,rotate] duration-150 hover:brightness-90 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle disabled:opacity-50"
          >
            Arm
          </button>
        </form>
      )}
      {spent !== null && current === null && !error && (
        <p className="mt-2 text-small text-haze" aria-live="polite">
          The price went past your{' '}
          <span className="font-semibold text-chalk tabular">{money(spent)}</span> auto-bid. Set a
          higher one, or bid yourself.
        </p>
      )}
      {error && (
        <p id="auto-bid-error" className="mt-2 text-small text-flare">
          {error}
        </p>
      )}
    </div>
  );
}
