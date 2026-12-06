import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

// A larger dialog for forms: centred on desktop, rising from the bottom on phones
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  children,
}: {
  open: boolean;
  size?: 'md' | 'lg';
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-pit/80 backdrop-blur-sm animate-[fade-in_160ms_var(--ease-snap)] data-[state=closed]:animate-[fade-out_140ms_var(--ease-exit)]" />
        <Dialog.Content
          className={`fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-sheet bg-deck p-6 shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_30px_80px_rgb(0_0_0/0.7)] animate-[rise_220ms_var(--ease-snap)] data-[state=closed]:animate-[sink_140ms_var(--ease-exit)] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[calc(100vw-2rem)] ${size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl'} sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sheet sm:p-8`}
        >
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="shout text-h3">{title}</Dialog.Title>
            <Dialog.Close
              className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-haze transition-colors hover:bg-stand hover:text-chalk"
              aria-label="Close"
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          {description && (
            <Dialog.Description className="mt-2 text-body text-mist">
              {description}
            </Dialog.Description>
          )}
          <div className="mt-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
