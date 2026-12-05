import gsap from 'gsap';
import { type ElementType, type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from './motion';

// Words rise out of their own line, as if lifted through a slot, in the wide cut of the display
// face. Anything in the same hero marked data-hero follows once the last word has landed, so
// the page arrives in one sequence rather than everything at once.
export function Headline({
  as: Tag = 'h1',
  children,
  className,
}: {
  as?: ElementType;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || prefersReducedMotion()) return;
    const hero = element.closest('section, header, [data-hero-root]') ?? element.parentElement;
    const followers = hero?.querySelectorAll<HTMLElement>('[data-hero]') ?? [];
    const context = gsap.context(() => {
      const timeline = gsap.timeline({ defaults: { ease: 'expo.out' } });
      timeline.from(element.querySelectorAll('[data-word]'), {
        yPercent: 118,
        rotate: 5,
        duration: 1.15,
        stagger: 0.075,
      });
      if (followers.length > 0) {
        timeline.from(
          followers,
          { y: 26, opacity: 0, duration: 0.9, stagger: 0.09, clearProps: 'transform,opacity' },
          '-=0.75',
        );
      }
    }, element);
    return () => context.revert();
  }, []);

  return (
    <Tag ref={ref} className={cn('shout shout-wide', className)}>
      {children}
    </Tag>
  );
}

// The outer span is the slot: it clips the word while it rises, with room left for descenders
export function Word({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className="-mb-[0.14em] inline-block overflow-hidden pb-[0.14em] align-bottom">
      <span data-word className={cn('inline-block origin-bottom-left', className)}>
        {children}
      </span>
    </span>
  );
}
