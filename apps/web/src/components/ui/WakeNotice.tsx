import { Check } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { serverWaking } from '../../lib/api';
import { serverWake } from '../../lib/server-wake';
import { Spinner } from './Spinner';

const pill =
  'flex items-center gap-2.5 rounded-full bg-deck px-5 py-3 text-small font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail),0_12px_40px_rgb(0_0_0/0.5)]';

// The free server sleeps when nobody has used it for a while. When a visitor asks for something
// before it is up, say that it is starting and that their request will go through, then say once
// that it is ready. A short wait passes without a flash: the message fades in after a moment.
export function WakeNotice() {
  const wake = useSyncExternalStore(serverWake.subscribe, serverWake.get);
  // Reads that are retrying because a running server restarted, for a deploy for example
  const retrying = useSyncExternalStore(serverWaking.subscribe, serverWaking.get);
  const starting = wake === 'starting' || retrying;

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 top-4 z-50 flex justify-center"
    >
      {starting ? (
        <p className={`${pill} animate-[fade-in_200ms_ease-out_700ms_both]`}>
          <Spinner />
          Starting the server. This can take up to a minute.
        </p>
      ) : wake === 'started' ? (
        <p className={`${pill} animate-[fade-in_200ms_ease-out_both]`}>
          <Check aria-hidden className="size-4 text-flash" />
          The server is ready.
        </p>
      ) : null}
    </div>
  );
}
