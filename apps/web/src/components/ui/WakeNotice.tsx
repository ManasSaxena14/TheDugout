import { useSyncExternalStore } from 'react';
import { serverWaking } from '../../lib/api';
import { Spinner } from './Spinner';

// The free server sleeps when nobody has used it for a while. While it wakes, say so, instead of
// leaving a page that looks broken. It fades in after a short wait, so one slow answer passes
// without a flash.
export function WakeNotice() {
  const waking = useSyncExternalStore(serverWaking.subscribe, serverWaking.get);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 top-4 z-50 flex justify-center"
    >
      {waking && (
        <p className="flex animate-[fade-in_200ms_ease-out_1200ms_both] items-center gap-2.5 rounded-full bg-deck px-5 py-3 text-small font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail),0_12px_40px_rgb(0_0_0/0.5)]">
          <Spinner />
          Waking the server. The free plan sleeps when idle; this takes a few seconds.
        </p>
      )}
    </div>
  );
}
