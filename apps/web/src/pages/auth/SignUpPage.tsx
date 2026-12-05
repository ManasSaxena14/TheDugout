import { PASSWORD_MIN_LENGTH, signUpSchema } from '@leagueforge/shared';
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

export function SignUpPage() {
  useTitle('Create account');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { fields, formError, validate, setFormError } = useFieldErrors();
  const [pending, setPending] = useState(false);
  const next = safeNext(params.get('next'));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = validate(signUpSchema, {
      displayName: form.get('displayName'),
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!input) return;
    setPending(true);
    const { data, error } = await auth.signUp.email({
      email: input.email,
      password: input.password,
      name: input.displayName,
    });
    setPending(false);
    if (error) return setFormError(authErrorMessage(error));

    // Projects that require verification issue no session until the code is entered.
    // Leave this guest-only page first, so refreshing the user cannot redirect away.
    const signedIn = Boolean(data && 'token' in data && data.token);
    const query = `email=${encodeURIComponent(input.email)}&next=${encodeURIComponent(next)}`;
    await navigate(`/verify-email?${query}${signedIn ? '&optional=1' : ''}`);
    void queryClient.invalidateQueries({ queryKey: keys.me });
  }

  return (
    <AuthLayout
      title="Join the auction"
      intro="Create an account to run your league or bid for a franchise."
    >
      <GoogleButton next={next} />
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        {formError && <Notice tone="danger">{formError}</Notice>}
        <TextField
          label="Your name"
          name="displayName"
          autoComplete="name"
          error={fields.displayName}
          autoFocus
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={fields.email}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={`${PASSWORD_MIN_LENGTH}+ characters. A short phrase works well.`}
          error={fields.password}
        />
        <Button type="submit" size="lg" loading={pending} className="mt-2 w-full">
          Create account
        </Button>
      </form>
      <p className="mt-8 text-small text-haze">
        Already in?{' '}
        <Link
          to="/sign-in"
          className="font-semibold text-paddle underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
