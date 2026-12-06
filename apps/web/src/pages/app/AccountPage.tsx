import { type CurrentUser, updateProfileRequestSchema } from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MailWarning } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { auth, authErrorMessage, endGuestSession } from '../../lib/neon';
import { keys } from '../../lib/query';
import { useTitle } from '../../lib/useTitle';

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="glass spotlight relative grid gap-6 rounded-card p-6 sm:p-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-10">
      <div>
        <h2 className="shout text-h3">{title}</h2>
        <p className="mt-2 text-small text-mist">{description}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}

function Profile({ user }: { user: CurrentUser }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { fields, formError, validate, fromError } = useFieldErrors();
  const save = useMutation({
    mutationFn: async (displayName: string) =>
      (await api<{ user: CurrentUser }>('PATCH', '/api/me', { displayName })).user,
    onSuccess: (updated) => {
      queryClient.setQueryData(keys.me, updated);
      notify('Name updated');
    },
    onError: fromError,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = validate(updateProfileRequestSchema, {
      displayName: new FormData(event.currentTarget).get('displayName'),
    });
    if (input) save.mutate(input.displayName);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {formError && <Notice tone="danger">{formError}</Notice>}
      <TextField
        label="Display name"
        name="displayName"
        defaultValue={user.displayName}
        autoComplete="name"
        error={fields.displayName}
      />
      <Button type="submit" variant="secondary" loading={save.isPending} className="w-fit">
        Save name
      </Button>
    </form>
  );
}

export function AccountPage() {
  useTitle('Account');
  const { data: user } = useCurrentUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!user) return null;
  if (user.guest) {
    return (
      <div className="flex max-w-xl flex-col gap-5">
        <h1 className="shout text-[clamp(2rem,6vw,3.5rem)] leading-[0.95]">You are a guest</h1>
        <p className="text-lead text-mist">
          {user.displayName} can run auctions on this device for 12 hours. Create an account to keep
          your leagues and invite people.
        </p>
        <Button
          size="lg"
          className="self-start"
          onClick={() => {
            endGuestSession();
            queryClient.clear();
            void navigate('/sign-up');
          }}
        >
          Create an account
        </Button>
      </div>
    );
  }

  async function signOutEverywhere() {
    setPending(true);
    setError(null);
    const { error: failure } = await auth.revokeSessions();
    setPending(false);
    if (failure) return setError(authErrorMessage(failure));
    notify('Signed out everywhere');
    queryClient.clear();
    void navigate('/sign-in', { replace: true });
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header className="mb-4">
        <p className="tag text-ice">Account</p>
        <h1 className="shout headline-sheen mt-3 text-[clamp(2.25rem,6vw,4rem)] leading-[0.95]">
          {user.displayName}
        </h1>
      </header>

      <Section title="Profile" description="How you show up to other members.">
        <Profile user={user} />
      </Section>

      <Section title="Email" description="Your sign-in address, managed by Neon Auth.">
        <div className="flex flex-col gap-4">
          <p className="flex items-center gap-2.5 text-lead font-semibold break-all">
            {user.email}
          </p>
          {user.emailVerified ? (
            <p className="tag inline-flex w-fit items-center gap-1.5 rounded-full bg-paddle px-3 py-1.5 font-bold text-paddle-ink">
              <BadgeCheck aria-hidden className="size-3.5" /> Verified
            </p>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="tag inline-flex items-center gap-1.5 rounded-full bg-ice px-3 py-1.5 font-bold text-ice-ink">
                <MailWarning aria-hidden className="size-3.5" /> Not verified
              </p>
              <p className="text-small text-mist">Verify to accept invitations to leagues.</p>
              <Link
                to={`/verify-email?email=${encodeURIComponent(user.email)}&next=%2Faccount&optional=1`}
                className="font-semibold text-paddle underline-offset-4 hover:underline"
              >
                Verify with a code
              </Link>
            </div>
          )}
        </div>
      </Section>

      <Section
        title="Sessions"
        description="Lost a phone or used a shared computer? End every session at once."
      >
        <div className="flex flex-col items-start gap-3">
          {error && <Notice tone="danger">{error}</Notice>}
          <Button variant="danger" loading={pending} onClick={() => void signOutEverywhere()}>
            Sign out everywhere
          </Button>
        </div>
      </Section>
    </div>
  );
}
