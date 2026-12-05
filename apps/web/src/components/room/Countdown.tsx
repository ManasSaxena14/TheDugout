import type { LiveLot } from '@leagueforge/shared';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/cn';

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// A ring that drains toward the server's deadline. It is redrawn every frame from the synced
// server clock, so it never jumps backwards and agrees with every other screen in the room.
export function Countdown({
  lot,
  serverNow,
  windowMs,
  onTick,
}: {
  lot: LiveLot | null;
  serverNow: () => number;
  windowMs: number;
  onTick?: (seconds: number) => void;
}) {
  const ring = useRef<SVGCircleElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const lastSecond = useRef<number | null>(null);
  const tickRef = useRef(onTick);
  useLayoutEffect(() => {
    tickRef.current = onTick;
  });

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const remaining = lot
        ? lot.deadline !== null
          ? Math.max(0, lot.deadline - serverNow())
          : (lot.remainingMs ?? 0)
        : 0;
      const share = lot ? Math.min(1, remaining / windowMs) : 0;
      if (ring.current) ring.current.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - share));
      const seconds = Math.ceil(remaining / 1000);
      if (label.current) label.current.textContent = lot ? String(seconds) : '–';
      const urgent = Boolean(lot && lot.deadline !== null && remaining < 5000);
      wrap.current?.toggleAttribute('data-urgent', urgent);
      if (urgent && seconds !== lastSecond.current && seconds > 0) tickRef.current?.(seconds);
      lastSecond.current = seconds;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [lot, serverNow, windowMs]);

  return (
    <div
      ref={wrap}
      role="timer"
      aria-label="Time left on this lot"
      className={cn(
        'group relative grid size-32 shrink-0 place-items-center sm:size-36',
        '[&[data-urgent]_circle.track]:stroke-ice [&[data-urgent]]:animate-[pulse-ring_1s_ease-in-out_infinite]',
      )}
    >
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90">
        <circle
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          stroke="var(--color-stand)"
          strokeWidth="8"
        />
        <circle
          ref={ring}
          className="track transition-[stroke] duration-300"
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          stroke="var(--color-ice)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE}
        />
      </svg>
      <div className="relative flex flex-col items-center">
        <span
          ref={label}
          className="shout text-h1 leading-none tabular group-data-[urgent]:text-flare"
        >
          –
        </span>
        <span className="tag mt-1 text-haze">
          {lot?.deadline === null && lot ? 'Paused' : 'Secs'}
        </span>
      </div>
    </div>
  );
}
