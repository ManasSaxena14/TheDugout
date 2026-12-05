import gsap from 'gsap';
import { type ReactNode, useEffect, useRef } from 'react';
import { cn } from '../../lib/cn';
import { hasFinePointer, prefersReducedMotion } from './motion';

// Draws its child a little toward the pointer while the pointer is near, and lets it settle
// back with a soft spring when it leaves. Mouse and trackpad only; touch and reduced motion
// get a still button.
export function Magnetic({
  children,
  className,
  strength = 0.28,
}: {
  children: ReactNode;
  className?: string;
  strength?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || prefersReducedMotion() || !hasFinePointer()) return;
    const x = gsap.quickTo(element, 'x', { duration: 0.45, ease: 'power3.out' });
    const y = gsap.quickTo(element, 'y', { duration: 0.45, ease: 'power3.out' });

    const move = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      x((event.clientX - (rect.left + rect.width / 2)) * strength);
      y((event.clientY - (rect.top + rect.height / 2)) * strength);
    };
    const leave = () => {
      gsap.to(element, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.45)' });
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', leave);
    return () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
    };
  }, [strength]);

  return (
    <span ref={ref} className={cn('inline-flex', className)}>
      {children}
    </span>
  );
}
