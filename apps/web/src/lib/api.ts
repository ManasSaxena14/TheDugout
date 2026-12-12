import type { ApiErrorBody, ErrorCode } from '@thedugout/shared';
import { getApiToken } from './neon';
import { untilAwake } from './server-wake';

export class ApiError extends Error {
  override name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const sessionEndedListeners = new Set<() => void>();

export const onSessionEnded = (listener: () => void) => {
  sessionEndedListeners.add(listener);
  return () => {
    sessionEndedListeners.delete(listener);
  };
};

// A server that is waking from sleep or restarting for a deploy answers 502 to 504, or not at all,
// for a few seconds. Reads are safe to repeat, so they try again with growing pauses; writes never
// repeat, so nothing is ever applied twice.
const WAKE_DELAYS_MS = [400, 900, 1800, 3500];
const waking = (status: number) => status === 502 || status === 503 || status === 504;

// Reads waiting on a server that has not answered properly yet, so the page can say it is waking
let wakingReads = 0;
const wakeListeners = new Set<() => void>();
const setWaking = (change: 1 | -1) => {
  wakingReads += change;
  wakeListeners.forEach((listener) => listener());
};
export const serverWaking = {
  subscribe: (listener: () => void) => {
    wakeListeners.add(listener);
    return () => {
      wakeListeners.delete(listener);
    };
  },
  get: () => wakingReads > 0,
};

async function send(
  method: Method,
  path: string,
  body: unknown,
  token: string | null,
  quiet = false,
) {
  // Held while the sleeping server starts, writes included, so nothing is sent into a cold start
  if (!path.startsWith('/api/health/')) await untilAwake(quiet);
  if (method !== 'GET') return request(method, path, body, token);
  let retrying = false;
  try {
    for (const delay of WAKE_DELAYS_MS) {
      try {
        const response = await request(method, path, body, token);
        // Readiness reports 503 on purpose; it is a real answer, not a server still waking
        if (!waking(response.status) || path.startsWith('/api/health/')) return response;
      } catch {
        // No answer at all: try again after the pause
      }
      if (!retrying) setWaking(1);
      retrying = true;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    return await request(method, path, body, token);
  } finally {
    if (retrying) setWaking(-1);
  }
}

function request(method: Method, path: string, body: unknown, token: string | null) {
  return fetch(path, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// `quiet` marks a request the page makes on its own, such as the list on the front page: it still
// waits for a sleeping server, but does not tell the visitor, who has not asked for anything yet
export async function api<T = void>(
  method: Method,
  path: string,
  body?: unknown,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<T> {
  let response: Response;
  try {
    const token = await getApiToken();
    response = await send(method, path, body, token, quiet);
    // A token can expire between the SDK's check and our request: fetch a fresh one once
    if (response.status === 401 && token) {
      const fresh = await getApiToken({ fresh: true });
      if (fresh) response = await send(method, path, body, fresh, quiet);
      else sessionEndedListeners.forEach((listener) => listener());
    }
  } catch {
    throw new ApiError(0, 'internal_error', 'Cannot reach The Dugout. Check your connection.');
  }

  if (response.status === 204 || response.status === 202) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (payload as Partial<ApiErrorBody> | null)?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'internal_error',
      error?.message ?? 'Something went wrong. Please try again.',
      error?.fields,
    );
  }
  return payload as T;
}

// Downloads a file the API generates, such as a report, under the name the server gives it
export async function download(path: string): Promise<void> {
  const response = await send('GET', path, undefined, await getApiToken());
  if (!response.ok)
    throw new ApiError(response.status, 'internal_error', 'Could not download the file');
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
