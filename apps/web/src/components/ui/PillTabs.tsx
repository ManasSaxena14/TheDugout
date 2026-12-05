import { useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { cn } from '../../lib/cn';

export interface PillTab {
  to: string;
  label: string;
  end?: boolean;
}

// Route tabs with a paddle pill that slides to the active tab instead of jumping
export function PillTabs({ label, tabs }: { label: string; tabs: PillTab[] }) {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const [pill, setPill] = useState<{ x: number; width: number; ready: boolean } | null>(null);

  useLayoutEffect(() => {
    const element = nav.current;
    if (!element) return;
    const measure = () => {
      const active = element.querySelector<HTMLElement>('[aria-current="page"]');
      setPill((previous) =>
        active
          ? { x: active.offsetLeft, width: active.offsetWidth, ready: previous !== null }
          : null,
      );
    };
    measure();
    // On narrow screens the strip scrolls; keep the open tab in sight without moving the page
    const active = element.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && element.scrollWidth > element.clientWidth) {
      const left = active.offsetLeft - (element.clientWidth - active.offsetWidth) / 2;
      element.scrollTo({ left: Math.max(0, left) });
    }
    // Fonts arriving or the viewport changing resize the tabs
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pathname, tabs.length]);

  return (
    <nav
      ref={nav}
      aria-label={label}
      className="relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-deck p-1.5 shadow-[inset_0_0_0_1px_var(--color-rail)] [scrollbar-width:none]"
    >
      {pill && (
        <span
          aria-hidden
          className={cn(
            'absolute top-1.5 bottom-1.5 left-0 rounded-full bg-paddle shadow-[0_0_24px_rgb(255_61_90/0.35)]',
            pill.ready &&
              'transition-[transform,translate,scale,rotate,width] duration-[240ms] ease-[cubic-bezier(0.34,1.3,0.64,1)]',
          )}
          style={{ width: pill.width, transform: `translateX(${pill.x}px)` }}
        />
      )}
      {tabs.map((tab) => (
        <NavLink
          key={tab.label}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              'relative z-10 rounded-full px-5 py-2.5 text-small font-bold whitespace-nowrap transition-colors duration-200 ease-snap',
              isActive ? 'text-paddle-ink' : 'text-mist hover:text-chalk',
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
