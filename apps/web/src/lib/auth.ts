import type { CurrentUser } from '@thedugout/shared';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { getApiToken } from './neon';
import { keys } from './query';

// Signed out is a normal state, not an error
async function fetchCurrentUser(): Promise<CurrentUser | null> {
  if (!(await getApiToken())) return null;
  try {
    return (await api<{ user: CurrentUser }>('GET', '/api/me')).user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

const currentUserQuery = { queryKey: keys.me, queryFn: fetchCurrentUser, staleTime: 5 * 60_000 };

export const useCurrentUser = () => useQuery(currentUserQuery);

// Started before the first render, so the session check runs alongside the page's own code
// instead of after it
export const prefetchCurrentUser = (client: QueryClient) => client.prefetchQuery(currentUserQuery);

export const readFragmentToken = (): string | null =>
  /token=([A-Za-z0-9_-]{43})/.exec(window.location.hash)?.[1] ?? null;

// Invitation tokens arrive in the URL fragment. Reading is pure; the fragment is then removed
// from the address bar and history so the token is not left behind
export function useFragmentToken(read: () => string | null = readFragmentToken): string | null {
  const [token] = useState(read);
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);
  return token;
}
