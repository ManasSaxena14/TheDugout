import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { crossOriginFor, retryOriginal, thumbnail } from '../../lib/image';
import { faceOf, framePhoto, photoSource } from '../../lib/photo';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

// Older hand-set framing: `#focus=x,y,zoom`
function focusOf(url: string): CSSProperties | undefined {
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
  eager = false,
}: {
  name: string;
  imageUrl: string | null | undefined;
  className?: string;
  accent?: string | null;
  // For the photo a page opens on, which should not wait its turn
  eager?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const holder = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const show = imageUrl && failed !== imageUrl;
  const face = imageUrl ? faceOf(imageUrl) : undefined;
  const framed = face !== undefined;

  useLayoutEffect(() => {
    const element = holder.current;
    if (!element || !framed) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      setBox((previous) =>
        previous && Math.abs(previous.w - width) < 1 && Math.abs(previous.h - height) < 1
          ? previous
          : { w: width, h: height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [framed]);

  let image: { src: string; style?: CSSProperties; framed: boolean } | null = null;
  if (show && face && box && box.w > 0) {
    const placed = framePhoto(face, box);
    image = {
      src: photoSource(imageUrl, box),
      framed: true,
      style: {
        width: placed.width,
        height: placed.height,
        transform: `translate(${placed.left}px, ${placed.top}px)`,
      },
    };
  } else if (show && !face) {
    image = { src: thumbnail(imageUrl, 330), style: focusOf(imageUrl), framed: false };
  }

  return (
    <span
      ref={holder}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-stand [container-type:inline-size] shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
        className,
      )}
      style={
        accent
          ? { backgroundImage: `linear-gradient(160deg, ${accent}55, transparent 70%)` }
          : undefined
      }
    >
      {image ? (
        <img
          src={image.src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          crossOrigin={crossOriginFor(image.src)}
          onError={(event) => {
            if (!retryOriginal(event, imageUrl ?? '')) setFailed(imageUrl ?? null);
          }}
          // Fades in once decoded, so a face never pops in half-drawn
          onLoad={(event) => {
            event.currentTarget.dataset.loaded = '';
          }}
          style={image.style}
          className={cn(
            'opacity-0 transition-opacity duration-500 ease-snap data-loaded:opacity-100 motion-reduce:opacity-100',
            image.framed
              ? 'absolute top-0 left-0 max-w-none'
              : 'size-full object-cover object-[50%_18%]',
          )}
        />
      ) : (
        !show && (
          <span aria-hidden className="shout text-[36cqw] leading-none text-mist">
            {initials(name)}
          </span>
        )
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}
