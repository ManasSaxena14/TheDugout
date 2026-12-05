import gsap from 'gsap';
import { type ElementType, type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from './motion';

// Words rise into place one after another, in the wide cut of the display face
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
    const context = gsap.context(() => {
      gsap.from(element.querySelectorAll('[data-word]'), {
        y: 48,
        rotate: 3,
        opacity: 0,
        duration: 0.9,
        ease: 'expo.out',
        stagger: 0.06,
      });
    }, element);
    return () => context.revert();
  }, []);

  return (
    <Tag ref={ref} className={cn('shout shout-wide', className)}>
      {children}
    </Tag>
  );
}

export function Word({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span data-word className={cn('inline-block', className)}>
      {children}
    </span>
  );
}
