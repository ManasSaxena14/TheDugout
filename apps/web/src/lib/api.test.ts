import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./neon', () => ({ getApiToken: () => Promise.resolve(null) }));
const { api, ApiError, serverWaking } = await import('./api');

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('api while the server wakes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('repeats a read through 502s and dropped connections until the server answers', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(502))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(200, { ok: 1 }));
    const result = api<{ ok: number }>('GET', '/api/orgs');
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('says the server is waking only while a read is waiting on it', async () => {
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200, {}));
    const seen: boolean[] = [];
    const stop = serverWaking.subscribe(() => seen.push(serverWaking.get()));
    const result = api('GET', '/api/orgs');
    await vi.runAllTimersAsync();
    await result;
    stop();
    expect(seen).toEqual([true, false]);
    expect(serverWaking.get()).toBe(false);
  });

  it('never repeats a write', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(503, { error: { code: 'internal_error', message: 'Down' } }),
    );
    const check = expect(api('POST', '/api/orgs', { name: 'x' })).rejects.toBeInstanceOf(ApiError);
    await vi.runAllTimersAsync();
    await check;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('takes a readiness 503 as the answer', async () => {
    fetchMock.mockResolvedValueOnce(reply(503, { status: 'unavailable' }));
    const check = expect(api('GET', '/api/health/ready')).rejects.toBeInstanceOf(ApiError);
    await vi.runAllTimersAsync();
    await check;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
