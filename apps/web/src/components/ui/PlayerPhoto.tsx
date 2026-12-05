import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { type Face, faceOf } from '../../lib/photo';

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

// Commons serves fixed thumbnail widths; ask for the smallest that stays sharp in this slot
const STEPS = [120, 250, 330, 500, 960, 1280, 1920];
function sized(url: string, needed: number, original: number): string {
  const bare = url.split('#')[0]!;
  if (!/commons\.wikimedia\.org\/wiki\/Special:FilePath\//.test(bare)) return bare;
  const step = STEPS.find((width) => width >= needed) ?? STEPS.at(-1)!;
  const width = Math.min(step, original);
  return `${bare.replace(/\?.*$/, '')}?width=${width}`;
}

// Where the photo sits so the face is centred a little above the middle and fills a share of
// the frame that suits its size: close up in a small badge, more of the player in a big card.
// It never leaves a gap at an edge.
function frame(face: Face, box: { w: number; h: number }) {
  const share = box.w < 80 ? 0.5 : box.w < 200 ? 0.4 : 0.28;
  const cover = Math.max(box.w / face.width, box.h / face.tall);
  const scale = Math.min(Math.max(cover, (share * box.h) / (face.height * face.tall)), cover * 3.5);
  const width = face.width * scale;
  const height = face.tall * scale;
  const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value));
  const left = clamp(box.w / 2 - face.x * width, box.w - width);
  const top = clamp(box.h * 0.44 - face.y * height, box.h - height);
  return { width, height, left, top };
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
    const placed = frame(face, box);
    const dpr = typeof window === 'undefined' ? 2 : Math.min(window.devicePixelRatio || 1, 2);
    image = {
      src: sized(imageUrl, placed.width * dpr, face.width),
      framed: true,
      style: {
        width: placed.width,
        height: placed.height,
        transform: `translate(${placed.left}px, ${placed.top}px)`,
      },
    };
  } else if (show && !face) {
    image = { src: imageUrl.split('#')[0]!, style: focusOf(imageUrl), framed: false };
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
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(imageUrl ?? null)}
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
