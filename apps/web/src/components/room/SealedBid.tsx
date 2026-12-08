import { useMoney } from '../../lib/money';
import { Lock } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { cn } from '../../lib/cn';
import { Spinner } from '../ui/Spinner';

interface SealedBidProps {
  basePrice: number;
  purse: number;
  // The most this team may bid and still afford the rest of its minimum squad
  most: number;
  // The amount this screen last put in for this lot
  placed: number | null;
  disabled: boolean;
  teamCode?: string;
  onSubmit: (amount: number) => Promise<string | null>;
}

// One hidden bid per team, which can be changed until the clock runs out. The room sees how many
// teams have bid, never how much.
export function SealedBid({
  basePrice,
  purse,
  most,
  placed,
  disabled,
  teamCode,
  onSubmit,
}: SealedBidProps) {
  const { format: money, units } = useMoney();
  const unit = units.large;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = Math.round(Number(value) * unit.value);
    if (!value.trim() || !Number.isFinite(amount))
      return setError(`Enter an amount in ${unit.label === 'Cr' ? 'crores' : 'millions'}`);
    if (amount < basePrice) return setError(`At least the base price, ${money(basePrice)}`);
    if (amount > purse) return setError(`More than the ${money(purse)} left in the purse`);
    if (amount > most) {
      return setError(`At most ${money(most)}, to keep enough for the rest of the squad`);
    }
    setPending(true);
    const message = await onSubmit(amount);
    setPending(false);
    setError(message);
    if (!message) setValue('');
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 rounded-sheet bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail-strong)]"
    >
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="sealed-bid" className="tag text-haze">
          Sealed bid{teamCode ? ` for ${teamCode}` : ''}
        </label>
        {placed !== null && (
          <span className="inline-flex items-center gap-1.5 text-small text-paddle">
            <Lock className="size-3.5" aria-hidden /> Yours: {money(placed)}
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            id="sealed-bid"
            inputMode="decimal"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            placeholder={String(Number((basePrice / unit.value).toFixed(2)))}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'sealed-bid-error' : undefined}
            className={cn(
              'h-16 w-full rounded-control bg-pit pr-14 pl-4 text-h3 text-chalk tabular placeholder:text-smoke',
              'shadow-[inset_0_0_0_1px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none disabled:opacity-50',
            )}
          />
          <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-body text-haze">
            {unit.label}
          </span>
        </div>
        <button
          type="submit"
          disabled={disabled || pending}
          className={cn(
            'sheen shout flex h-16 shrink-0 items-center gap-2 rounded-sheet px-6 text-body transition-[transform,translate,scale,rotate,box-shadow] duration-150 ease-snap',
            'bg-paddle text-paddle-ink shadow-[0_6px_0_var(--color-paddle-deep)] enabled:active:translate-y-[5px] enabled:active:shadow-[0_1px_0_var(--color-paddle-deep)]',
            'disabled:cursor-not-allowed disabled:bg-stand disabled:text-smoke disabled:shadow-none',
          )}
        >
          {pending ? <Spinner /> : <Lock className="size-5" aria-hidden />}
          {placed !== null ? 'Change' : 'Seal'}
        </button>
      </div>
      <p id="sealed-bid-error" className="min-h-5 text-small" aria-live="polite">
        {error ? (
          <span className="text-flare">{error}</span>
        ) : (
          <span className="text-haze">Highest bid wins at its own price; earlier wins a tie.</span>
        )}
      </p>
    </form>
  );
}
