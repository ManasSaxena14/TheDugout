import type { FranchiseSummary } from '@thedugout/shared';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { crossOriginFor, retryOriginal, thumbnail } from '../../lib/image';

type CrestFranchise = Pick<
  FranchiseSummary,
  'code' | 'name' | 'primaryColor' | 'secondaryColor' | 'logoUrl'
>;

// The team's logo when one is available, otherwise a monogram badge in the team's colours
export function Crest({ franchise, className }: { franchise: CrestFranchise; className?: string }) {
  const [failed, setFailed] = useState(false);
  const showLogo = franchise.logoUrl && !failed;

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[30%] [container-type:inline-size]',
        className,
      )}
      style={{
        background: showLogo
          ? 'rgb(255 255 255 / 0.94)'
          : `linear-gradient(135deg, ${franchise.primaryColor} 0 58%, ${franchise.secondaryColor} 58% 100%)`,
        boxShadow: `inset 0 0 0 2px ${franchise.secondaryColor}55, 0 10px 30px -12px ${franchise.primaryColor}`,
      }}
    >
      {showLogo ? (
        <img
          src={thumbnail(franchise.logoUrl!, 250)}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin={crossOriginFor(thumbnail(franchise.logoUrl!, 250))}
          className="size-[82%] object-contain"
          onError={(event) => {
            if (!retryOriginal(event, franchise.logoUrl!)) setFailed(true);
          }}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            'shout leading-none text-white [text-shadow:0_2px_0_rgb(0_0_0/0.35)]',
            // Longer codes need smaller letters to stay inside the badge
            franchise.code.length <= 2
              ? 'text-[34cqw]'
              : franchise.code.length === 3
                ? 'text-[25cqw]'
                : 'text-[20cqw]',
          )}
        >
          {franchise.code}
        </span>
      )}
      <span className="sr-only">{franchise.name}</span>
    </span>
  );
}
