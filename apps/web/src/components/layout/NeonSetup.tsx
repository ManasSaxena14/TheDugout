import { Wordmark } from '../ui/Wordmark';

// Shown instead of the app until Neon Auth is configured, so a missing setting is obvious
export function NeonSetup() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-5">
      <Wordmark className="text-h3" />
      <p className="tag mt-14 text-ice">Setup needed</p>
      <h1 className="shout mt-3 text-h1">Connect Neon Auth</h1>
      <p className="mt-4 text-lead text-mist">
        Sign-in runs on Neon Auth. Add your project&apos;s Auth URL to the{' '}
        <code className="font-mono text-chalk">.env</code> file at the project root, then restart
        the dev servers.
      </p>
      <pre className="mt-6 overflow-x-auto rounded-card bg-pit p-5 font-mono text-small text-paddle shadow-[inset_0_0_0_1px_var(--color-rail-strong)]">
        {`NEON_AUTH_URL=https://<endpoint>.neonauth.<region>.aws.neon.tech/neondb/auth
VITE_NEON_AUTH_URL=\${NEON_AUTH_URL}`}
      </pre>
      <p className="mt-4 text-small text-haze">
        Find it in the Neon console under your project&apos;s Auth settings. The README has the full
        steps.
      </p>
    </main>
  );
}
