import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';
import { ToastContext } from './toast-context';

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; leaving?: boolean }[]>([]);

  const notify = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, message }]);
    // Marked first so it can slide away, then removed once the exit has played
    window.setTimeout(
      () =>
        setToasts((current) =>
          current.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)),
        ),
      3850,
    );
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      4000,
    );
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'flex items-center gap-2.5 rounded-full bg-chalk px-5 py-3 text-body font-semibold text-void shadow-[0_12px_40px_rgb(0_0_0/0.5)]',
              toast.leaving
                ? 'animate-[sink_150ms_var(--ease-exit)_both]'
                : 'animate-[rise_220ms_var(--ease-spring)]',
            )}
          >
            <Check aria-hidden className="size-4 rounded-full bg-paddle p-0.5 text-paddle-ink" />
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
