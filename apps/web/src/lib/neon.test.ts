import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('returning from Google', () => {
  it('hands the one-time code to the session check and clears it from the address', async () => {
    const replaceState = vi.fn();
    const requests: string[] = [];
    const claims = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 }));
    vi.stubEnv('VITE_NEON_AUTH_URL', 'https://auth.example.test/auth');
    vi.stubGlobal('window', {
      location: {
        search: '?neon_auth_session_verifier=abc',
        href: 'https://app.example.test/?neon_auth_session_verifier=abc',
      },
      history: { state: null, replaceState },
    });
    vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn() });
    vi.stubGlobal('fetch', (input: unknown) => {
      requests.push(String(input));
      return Promise.resolve(
        new Response(JSON.stringify({ session: {}, user: {} }), {
          headers: { 'content-type': 'application/json', 'set-auth-jwt': `h.${claims}.s` },
        }),
      );
    });

    const { getApiToken } = await import('./neon');

    expect(await getApiToken()).toBe(`h.${claims}.s`);
    expect(requests[0]).toContain('neon_auth_session_verifier=abc');
    expect(String(replaceState.mock.calls[0]?.[2])).toBe('https://app.example.test/');
  });
});
