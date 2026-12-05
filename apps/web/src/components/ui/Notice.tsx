import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Tone = 'info' | 'success' | 'danger';

const tones: Record<Tone, string> = {
  info: 'shadow-[inset_0_0_0_1px_var(--color-rail-strong)] text-mist',
  success: 'shadow-[inset_0_0_0_1px_rgb(236_213_168/0.45)] text-chalk',
  danger: 'shadow-[inset_0_0_0_1px_rgb(255_160_64/0.5)] text-chalk',
};

const markers: Record<Tone, string> = { info: 'bg-mist', success: 'bg-ice', danger: 'bg-flare' };

export function Notice({
  tone = 'info',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex gap-3 rounded-control bg-deck px-4 py-3.5 text-body',
        tones[tone],
        className,
      )}
    >
      <span aria-hidden className={cn('mt-2 size-2 shrink-0 rounded-full', markers[tone])} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
