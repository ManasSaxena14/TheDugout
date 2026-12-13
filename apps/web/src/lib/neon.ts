import { createAuthClient } from 'better-auth/client';
import { emailOTPClient } from 'better-auth/client/plugins';
import { untilAwake } from './server-wake';

const url = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(url);

// Neon Auth is a hosted Better Auth server, so the plain Better Auth client talks to it directly.
// Only the email-code plugin is loaded, which keeps the first download small.
export const auth = createAuthClient({
  baseURL: url ?? 'http://neon-auth.invalid/auth',
  plugins: [emailOTPClient()],
  fetchOptions: {
    credentials: 'include',
    onSuccess: ({ request, response }) => {
      // Neon returns the API token in a response header alongside the session
      const jwt = response.headers.get('set-auth-jwt');
      const sessionCheck = request.url.toString().includes('/get-session');
      // Signing in, out or verifying changes who this is, so a remembered answer is stale
      if (!sessionCheck) signedOutAt = 0;
      if (jwt) remember(jwt);
      else if (!sessionCheck) forget();
    },
  },
});

// Tokens live for minutes; reuse one until shortly before it expires
const EXPIRY_MARGIN_MS = 60_000;
let cached: { token: string; expiresAt: number } | null = null;
let inFlight: Promise<string | null> | null = null;
// A visitor with no session would otherwise cost a round trip to the auth server on every API
// call; the answer is trusted briefly, and any sign-in in this tab clears it at once
const SIGNED_OUT_TRUST_MS = 30_000;
let signedOutAt = 0;

function remember(token: string) {
  try {
    const segment = token.split('.')[1] ?? '';
    const payload = JSON.parse(atob(segment.replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: number;
    };
    cached = payload.exp ? { token, expiresAt: payload.exp * 1000 } : null;
    signedOutAt = 0;
    markSession(true);
  } catch {
    cached = null;
  }
}

// Remembers that this browser had a session, so only then is a visitor kept waiting for the
// auth server before the first screen is drawn
const SEEN_KEY = 'dg:seen';

function markSession(present: boolean) {
  try {
    if (present) localStorage.setItem(SEEN_KEY, '1');
    else localStorage.removeItem(SEEN_KEY);
  } catch {
    // Storage blocked: the front door simply draws the landing page first
  }
}

export function maybeSignedIn(): boolean {
  if (pendingVerifier() || guestToken()) return true;
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

function forget() {
  cached = null;
}

// A guest session is a token the API signed itself. It is kept in this browser until it expires
// or the guest signs out, and it takes precedence over a Neon session while it lasts.
const GUEST_KEY = 'dg:guest';

function guestToken(): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(GUEST_KEY) ?? 'null') as {
      token: string;
      expiresAt: string;
    } | null;
    if (stored && new Date(stored.expiresAt).getTime() - EXPIRY_MARGIN_MS > Date.now()) {
      return stored.token;
    }
    localStorage.removeItem(GUEST_KEY);
  } catch {
    // Storage blocked: guests cannot stay signed in, accounts still work
  }
  return null;
}

export async function startGuestSession(): Promise<void> {
  // Waits for a sleeping server like every other request, so a guest never sees a cold start fail
  await untilAwake();
  const response = await fetch('/api/auth/guest', { method: 'POST' });
  const body = (await response.json().catch(() => null)) as {
    session?: { token: string; expiresAt: string };
    error?: { message?: string };
  } | null;
  if (!response.ok || !body?.session) {
    throw new Error(body?.error?.message ?? 'Guest access is not available right now');
  }
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(body.session));
  } catch {
    throw new Error('This browser is blocking storage, so a guest session cannot be kept');
  }
}

export function endGuestSession(): void {
  try {
    localStorage.removeItem(GUEST_KEY);
  } catch {
    // Nothing stored
  }
}

// After Google, Neon sends the browser back with a one-time code in the address. The session
// check has to hand it back, or the sign-in is never completed and the visitor looks signed out.
const VERIFIER = 'neon_auth_session_verifier';

const pendingVerifier = () => new URLSearchParams(window.location.search).get(VERIFIER);

function dropVerifier() {
  const address = new URL(window.location.href);
  address.searchParams.delete(VERIFIER);
  window.history.replaceState(window.history.state, '', address);
}

// The API verifies this JWT against Neon's public keys. `fresh` skips the cached copy, for
// example right after the email is verified and the claims have changed.
export async function getApiToken(options: { fresh?: boolean } = {}): Promise<string | null> {
  const verifier = pendingVerifier();
  // Coming back from Google replaces any guest session left in this browser
  if (verifier) endGuestSession();
  const guest = guestToken();
  if (guest) return guest;
  if (!authConfigured) return null;
  if (options.fresh || verifier) {
    forget();
    signedOutAt = 0;
  }
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.token;
  if (!cached && Date.now() - signedOutAt < SIGNED_OUT_TRUST_MS) return null;

  inFlight ??= auth
    .getSession({
      query: { disableCookieCache: true, ...(verifier && { [VERIFIER]: verifier }) },
    })
    .then(({ data }) => {
      if (data && verifier) dropVerifier();
      if (!data) {
        forget();
        signedOutAt = Date.now();
        markSession(false);
      }
      return data ? (cached?.token ?? null) : null;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

// Better Auth reports failures as { error: { message } } rather than throwing
export function authErrorMessage(
  error: { message?: string; code?: string } | null | undefined,
): string {
  if (!error) return 'Something went wrong. Please try again.';
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'Incorrect email or password';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'An account with this email already exists. Sign in instead.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Verify your email first. We can send you a new code.';
    case 'INVALID_OTP':
      return 'That code is not right. Check it and try again.';
    case 'OTP_EXPIRED':
      return 'That code has expired. Send a new one.';
    case 'TOO_MANY_ATTEMPTS':
      return 'Too many attempts. Wait a moment and try again.';
    default:
      return error.message || 'Something went wrong. Please try again.';
  }
}
