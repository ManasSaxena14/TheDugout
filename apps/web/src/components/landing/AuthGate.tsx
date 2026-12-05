import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, UserRound } from 'lucide-react';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { keys } from '../../lib/query';
import { startGuestSession } from '../../lib/neon';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Notice';
import { Sheet } from '../ui/Sheet';
import { type Gate, GateContext } from './auth-gate-context';

const withNext = (path: string, next: string) =>
  next === '/' ? path : `${path}?next=${encodeURIComponent(next)}`;

// Everything on the landing page is open to look at; the first thing that would change anything
// asks who you are, with a guest pass for anyone who only wants to try it
export function AuthGateProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<{ next: string; reason?: string } | null>(null);
  const [guestPending, setGuestPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guest = useCallback(
    async (next: string) => {
      setGuestPending(true);
      setError(null);
      try {
        await startGuestSession();
        await queryClient.invalidateQueries({ queryKey: keys.me });
        setTarget(null);
        await navigate(next);
      } catch (failure) {
        setError((failure as Error).message);
        setTarget((current) => current ?? { next });
      } finally {
        setGuestPending(false);
      }
    },
    [navigate, queryClient],
  );

  const gate = useMemo<Gate>(
    () => ({
      open: (next, reason) => {
        setError(null);
        setTarget({ next, reason });
      },
      guest,
      guestPending,
    }),
    [guest, guestPending],
  );

  return (
    <GateContext value={gate}>
      {children}
      <Sheet
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={target?.reason ?? 'Take a seat at the table'}
        description="Sign in to keep your leagues, or step in as a guest for the day."
      >
        <div className="flex flex-col gap-3">
          <Link
            to={withNext('/sign-up', target?.next ?? '/')}
            className="sheen shout flex h-14 items-center justify-between rounded-control bg-paddle px-5 text-body text-paddle-ink shadow-[0_5px_0_var(--color-paddle-deep)] transition-[transform,translate,scale,rotate,box-shadow,background-color] duration-150 ease-snap hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle active:translate-y-[4px] active:shadow-[0_1px_0_var(--color-paddle-deep)]"
          >
            Create an account <ArrowRight aria-hidden className="size-5" />
          </Link>
          <Link
            to={withNext('/sign-in', target?.next ?? '/')}
            className="flex h-14 items-center justify-between rounded-control px-5 text-body font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-colors duration-150 hover:bg-stand focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle"
          >
            I have an account, sign in <ArrowRight aria-hidden className="size-5" />
          </Link>
          <div className="my-2 flex items-center gap-3 text-small text-haze">
            <span className="h-px flex-1 bg-[var(--color-rail-strong)]" />
            or
            <span className="h-px flex-1 bg-[var(--color-rail-strong)]" />
          </div>
          <Button
            variant="secondary"
            size="lg"
            loading={guestPending}
            onClick={() => void guest(target?.next ?? '/')}
            icon={<UserRound aria-hidden className="size-5" />}
          >
            Continue as a guest
          </Button>
          <p className="text-small text-haze">
            A guest session lasts 12 hours on this device. Guests can run auctions but cannot invite
            anyone by email.
          </p>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Sheet>
    </GateContext>
  );
}
