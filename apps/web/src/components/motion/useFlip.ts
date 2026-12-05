import { type RefObject, useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from './motion';

const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

// Children marked with data-flip="<key>" glide from where they were to where they now are
// whenever the list re-renders, and new ones grow in, so a reorder reads as movement rather
// than a jump. Transform and opacity only, run by the compositor through the Web Animations API.
export function useFlip(container: RefObject<HTMLElement | null>, key: unknown) {
  const last = useRef(new Map<string, DOMRect>());
  const first = useRef(true);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const items = root.querySelectorAll<HTMLElement>('[data-flip]');
    // Positions are kept relative to the list, so a page that scrolls or a panel above that grows
    // between two renders does not send every row flying in from somewhere else
    const origin = root.getBoundingClientRect();
    const next = new Map<string, DOMRect>();
    const still = prefersReducedMotion();

    items.forEach((item) => {
      const id = item.dataset.flip ?? '';
      const box = item.getBoundingClientRect();
      const now = new DOMRect(box.left - origin.left, box.top - origin.top, box.width, box.height);
      next.set(id, now);
      if (still || first.current) return;
      const before = last.current.get(id);
      if (!before) {
        item.animate(
          [
            { opacity: 0, transform: 'translateY(-8px) scale(0.97)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 260, easing: EASE },
        );
        return;
      }
      const dx = before.left - now.left;
      const dy = before.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      item.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 320,
        easing: EASE,
      });
    });

    last.current = next;
    first.current = false;
  }, [container, key]);
}
