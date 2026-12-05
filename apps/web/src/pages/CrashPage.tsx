import { useRouteError } from 'react-router';
import { Wordmark } from '../components/ui/Wordmark';

// What a screen shows when it breaks, instead of going blank. The room keeps running on the
// server, so reloading brings the person straight back to it.
export function CrashPage() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-5">
      <Wordmark />
      <h1 className="shout mt-16 text-h1">This screen broke.</h1>
      <p className="mt-4 max-w-lg text-lead text-mist">
        Something went wrong on our side. If you were in a live auction it carries on without you:
        reload and you are straight back in the room.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-10 flex h-14 w-fit items-center rounded-control bg-paddle px-6 font-bold text-paddle-ink shadow-[0_6px_0_var(--color-paddle-deep)] transition-transform active:translate-y-[5px] active:shadow-[0_1px_0_var(--color-paddle-deep)]"
      >
        Reload
      </button>
    </main>
  );
}
