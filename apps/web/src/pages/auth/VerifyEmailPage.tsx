import { otpSchema } from '@leagueforge/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { auth, authErrorMessage, getApiToken } from '../../lib/neon';
import { keys } from '../../lib/query';
import { safeNext } from '../../lib/redirect';
import { useTitle } from '../../lib/useTitle';
import { CodeInput } from './CodeInput';

export function VerifyEmailPage() {
  useTitle('Verify your email');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const email = params.get('email') ?? '';
  const next = safeNext(params.get('next'));
  const optional = params.has('optional');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const sent = useRef(false);

  async function send() {
    setError(null);
    const { error: failure } = await auth.emailOtp.sendVerificationOtp({
      email,
      type: 'email-verification',
    });
    if (failure) setError(authErrorMessage(failure));
    else setNotice(`We sent a 6-digit code to ${email}.`);
  }

  useEffect(() => {
    if (sent.current || !email) return;
    sent.current = true;
    void send();
    // Sends once on arrival; later sends come from the button
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = otpSchema.safeParse(code);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Enter the code');
    setPending(true);
    const { error: failure } = await auth.emailOtp.verifyEmail({ email, otp: parsed.data });
    setPending(false);
    if (failure) return setError(authErrorMessage(failure));
    // The cached token still says unverified; fetch one that carries the new status
    await getApiToken({ fresh: true });
    await queryClient.invalidateQueries({ queryKey: keys.me });
    void navigate(next, { replace: true });
  }

  if (!email) {
    return (
      <AuthLayout title="Verify your email">
        <Notice tone="danger">This link is missing an email address.</Notice>
        <Link to="/sign-in" className="mt-6 block text-small font-semibold text-paddle">
          Go to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Check your inbox"
      intro={
        <>
          Enter the code we sent to <span className="font-semibold text-chalk">{email}</span>.
          Verified accounts can accept invitations to leagues.
        </>
      }
    >
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-6">
        {notice && !error && <Notice tone="success">{notice}</Notice>}
        <CodeInput value={code} onChange={setCode} error={error ?? undefined} />
        <Button type="submit" size="lg" loading={pending} className="w-full">
          Verify email
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-small">
        <button
          type="button"
          onClick={() => void send()}
          className="font-semibold text-paddle underline-offset-4 hover:underline"
        >
          Send a new code
        </button>
        {optional && (
          <Link
            to={next}
            className="font-medium text-mist underline-offset-4 hover:text-chalk hover:underline"
          >
            Do this later
          </Link>
        )}
      </div>
    </AuthLayout>
  );
}
