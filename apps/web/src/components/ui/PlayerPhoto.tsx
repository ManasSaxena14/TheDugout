import { useState } from 'react';
import { cn } from '../../lib/cn';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

// Action shots carry where the face is as `#focus=x,y,zoom` (percentages and a scale), so the
// badge can frame the face rather than the whole field. The fragment never reaches the server.
function focusOf(url: string) {
  const match = /#focus=([\d.]+),([\d.]+),([\d.]+)$/.exec(url);
  if (!match) return undefined;
  const [x, y, zoom] = match.slice(1).map(Number) as [number, number, number];
  const origin = `${x}% ${y}%`;
  return { objectPosition: origin, transformOrigin: origin, transform: `scale(${zoom})` };
}

// A player's photo, or an initials badge when there is none or it fails to load
export function PlayerPhoto({
  name,
  imageUrl,
  className,
  accent,
}: {
  name: string;
  imageUrl: string | null | undefined;
  className?: string;
  accent?: string | null;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = imageUrl && failed !== imageUrl;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-stand [container-type:inline-size] shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
        className,
      )}
      style={
        accent
          ? { backgroundImage: `linear-gradient(160deg, ${accent}55, transparent 70%)` }
          : undefined
      }
    >
      {show ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(imageUrl)}
          // Fades in once decoded, so a face never pops in half-drawn
          onLoad={(event) => {
            event.currentTarget.dataset.loaded = '';
          }}
          style={focusOf(imageUrl)}
          className="size-full object-cover object-top opacity-0 transition-opacity duration-500 ease-snap data-loaded:opacity-100 motion-reduce:opacity-100"
        />
      ) : (
        <span aria-hidden className="shout text-[36cqw] leading-none text-mist">
          {initials(name)}
        </span>
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}
