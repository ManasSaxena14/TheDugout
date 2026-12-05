import { emailOnlySchema, PASSWORD_MIN_LENGTH, resetPasswordSchema } from '@leagueforge/shared';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { useFieldErrors } from '../../components/ui/useForm';
import { auth, authErrorMessage } from '../../lib/neon';
import { useTitle } from '../../lib/useTitle';
import { CodeInput } from './CodeInput';

// Two steps on one page: ask for a code, then use it to set a new password
export function ForgotPasswordPage() {
  useTitle('Reset password');
  const navigate = useNavigate();
  const { fields, formError, validate, setFormError } = useFieldErrors();
  const [email, setEmail] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);

  async function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = validate(emailOnlySchema, {
      email: new FormData(event.currentTarget).get('email'),
    });
    if (!input) return;
    setPending(true);
    const { error } = await auth.emailOtp.sendVerificationOtp({
      email: input.email,
      type: 'forget-password',
    });
    setPending(false);
    if (error) return setFormError(authErrorMessage(error));
    setEmail(input.email);
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = validate(resetPasswordSchema, {
      otp: code,
      password: new FormData(event.currentTarget).get('password'),
    });
    if (!input || !email) return;
    setPending(true);
    const { error } = await auth.emailOtp.resetPassword({
      email,
      otp: input.otp,
      password: input.password,
    });
    setPending(false);
    if (error) return setFormError(authErrorMessage(error));
    void navigate('/sign-in?reset=1', { replace: true });
  }

  return (
    <AuthLayout
      title={email ? 'New password' : 'Reset password'}
      intro={
        email
          ? `Enter the code we sent to ${email} and choose a new password.`
          : 'We will email you a 6-digit code.'
      }
    >
      {formError && (
        <Notice tone="danger" className="mb-5">
          {formError}
        </Notice>
      )}
      {email ? (
        <form noValidate onSubmit={(event) => void reset(event)} className="flex flex-col gap-6">
          <CodeInput value={code} onChange={setCode} error={fields.otp} />
          <TextField
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            hint={`${PASSWORD_MIN_LENGTH}+ characters.`}
            error={fields.password}
          />
          <Button type="submit" size="lg" loading={pending} className="w-full">
            Update password
          </Button>
        </form>
      ) : (
        <form
          noValidate
          onSubmit={(event) => void requestCode(event)}
          className="flex flex-col gap-5"
        >
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            error={fields.email}
            autoFocus
          />
          <Button type="submit" size="lg" loading={pending} className="w-full">
            Send code
          </Button>
        </form>
      )}
      <Link
        to="/sign-in"
        className="mt-8 block text-small font-medium text-mist underline-offset-4 hover:text-chalk hover:underline"
      >
        Back to sign in
      </Link>
    </AuthLayout>
  );
}
