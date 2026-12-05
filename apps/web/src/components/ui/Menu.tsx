import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

export function MenuContent({
  children,
  align = 'end',
}: {
  children: ReactNode;
  align?: 'start' | 'end';
}) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        sideOffset={6}
        className="z-40 min-w-56 origin-[var(--radix-dropdown-menu-content-transform-origin)] animate-[pop_160ms_var(--ease-snap)] data-[state=closed]:animate-[shrink_110ms_var(--ease-exit)] rounded-card bg-tier p-1.5 shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_24px_60px_rgb(0_0_0/0.6)]"
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export function MenuItem({
  children,
  onSelect,
  tone = 'default',
}: {
  children: ReactNode;
  onSelect?: () => void;
  tone?: 'default' | 'danger';
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cn(
        'flex h-10 cursor-default items-center gap-2.5 rounded-[12px] px-3 text-body font-medium outline-none select-none',
        'data-[highlighted]:bg-stand',
        tone === 'danger' ? 'text-flare' : 'text-mist data-[highlighted]:text-chalk',
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className="tag px-3 pt-2.5 pb-1.5 text-haze">{children}</DropdownMenu.Label>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="my-1.5 h-px bg-rail" />;
}
