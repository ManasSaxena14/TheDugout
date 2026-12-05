import { signInSchema } from '@leagueforge/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { useFieldErrors } from '../../components/ui/useForm';
import { auth, authErrorMessage } from '../../lib/neon';
import { keys } from '../../lib/query';
import { safeNext } from '../../lib/redirect';
import { useTitle } from '../../lib/useTitle';
import { GoogleButton } from './GoogleButton';

export function SignInPage() {
  useTitle('Sign in');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { fields, formError, validate, setFormError } = useFieldErrors();
  const [pending, setPending] = useState(false);
  const [unverified, setUnverified] = useState<string | null>(null);
  const next = safeNext(params.get('next'));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = validate(signInSchema, {
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!input) return;
    setPending(true);
    setUnverified(null);
    const { error } = await auth.signIn.email(input);
    setPending(false);
    if (error) {
      if (error.code === 'EMAIL_NOT_VERIFIED') setUnverified(input.email);
      setFormError(authErrorMessage(error));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: keys.me });
    void navigate(next, { replace: true });
  }

  return (
    <AuthLayout title="Welcome back" intro="Sign in and get back in the room.">
      {params.get('error') === 'google' && (
        <Notice tone="danger" className="mb-6">
          Google sign-in did not complete. Try again.
        </Notice>
      )}
      {params.get('expired') && (
        <Notice className="mb-6">Your session ended. Sign in again.</Notice>
      )}
      {params.get('reset') && (
        <Notice tone="success" className="mb-6">
          Password updated. Sign in with your new one.
        </Notice>
      )}
      <GoogleButton next={next} />
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        {formError && (
          <Notice tone="danger">
            {formError}
            {unverified && (
              <>
                {' '}
                <Link
                  className="font-semibold text-paddle underline-offset-4 hover:underline"
                  to={`/verify-email?email=${encodeURIComponent(unverified)}&next=${encodeURIComponent(next)}`}
                >
                  Verify now
                </Link>
              </>
            )}
          </Notice>
        )}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={fields.email}
          autoFocus
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={fields.password}
        />
        <Button type="submit" size="lg" loading={pending} className="mt-2 w-full">
          Sign in
        </Button>
      </form>
      <div className="mt-8 flex flex-col gap-3 text-small text-haze">
        <Link
          to="/forgot-password"
          className="w-fit font-medium text-mist underline-offset-4 hover:text-chalk hover:underline"
        >
          Forgot your password?
        </Link>
        <p>
          New here?{' '}
          <Link
            to={`/sign-up${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}
            className="font-semibold text-paddle underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
