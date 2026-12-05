import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { ToastContext } from './toast-context';

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);

  const notify = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, message }]);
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
            className="flex animate-[rise_220ms_var(--ease-snap)] items-center gap-2.5 rounded-full bg-chalk px-5 py-3 text-body font-semibold text-void shadow-[0_12px_40px_rgb(0_0_0/0.5)]"
          >
            <Check aria-hidden className="size-4 rounded-full bg-paddle p-0.5 text-paddle-ink" />
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
