import { useMoney } from '../../lib/money';
import {} from '@leagueforge/shared';
import gsap from 'gsap';
import { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../motion/motion';

// The current price. A new bid rolls the number up and punches it, so a change is impossible to
// miss from across a room; the text always lands on the exact server price. The text is written
// here rather than rendered, so the animation and React never fight over the same node.
export function RollingPrice({ value, className }: { value: number; className?: string }) {
  const { format: money } = useMoney();
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const from = shown.current;
    shown.current = value;
    if (from === null || from === value || prefersReducedMotion()) {
      element.textContent = money(value);
      return;
    }
    const counter = { amount: from };
    const roll = gsap.to(counter, {
      amount: value,
      duration: 0.35,
      ease: 'power3.out',
      onUpdate: () => {
        element.textContent = money(Math.round(counter.amount / 100_000) * 100_000);
      },
      onComplete: () => {
        element.textContent = money(value);
      },
    });
    gsap.set(element, { transformPerspective: 600 });
    const punch = gsap.fromTo(
      element,
      { scale: 1.18, rotateX: -35 },
      { scale: 1, rotateX: 0, duration: 0.45, ease: 'back.out(2.2)' },
    );
    return () => {
      roll.kill();
      punch.kill();
      element.textContent = money(value);
    };
  }, [value, money]);

  return <span ref={ref} aria-hidden className={`inline-block ${className ?? ''}`} />;
}
