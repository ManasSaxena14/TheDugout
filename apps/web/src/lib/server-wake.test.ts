import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetServerWake, serverWake, untilAwake, wakeServer } from './server-wake';

const answer = (status: number) => Promise.resolve(new Response('{}', { status }));

describe('waking the server', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    resetServerWake();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lets requests through at once when nothing is waking', async () => {
    let done = false;
    void untilAwake().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(serverWake.get()).toBe('none');
  });

  it('shows nothing when the server is up before anyone asks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => answer(200)),
    );
    wakeServer();
    await vi.advanceTimersByTimeAsync(0);
    await untilAwake();
    expect(serverWake.get()).toBe('none');
  });

  it('holds a request while the server starts, then says it is ready, then goes quiet', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('no answer'))
      .mockImplementationOnce(() => answer(502))
      .mockImplementation(() => answer(200));
    vi.stubGlobal('fetch', fetch);
    wakeServer();

    let sent = false;
    void untilAwake().then(() => (sent = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(serverWake.get()).toBe('starting');
    expect(sent).toBe(false);

    // No answer, then 502, then ready, 1.3 s after the request was held
    await vi.advanceTimersByTimeAsync(1300);
    expect(sent).toBe(true);
    expect(serverWake.get()).toBe('started');

    await vi.advanceTimersByTimeAsync(3000);
    expect(serverWake.get()).toBe('none');
    // Once up, nothing is held and nothing is shown
    await untilAwake();
    expect(serverWake.get()).toBe('none');
  });

  it('keeps asking while the database is still waking', async () => {
    // Readiness says 503 until the database and Redis answer
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => answer(503))
      .mockImplementationOnce(() => answer(503))
      .mockImplementation(() => answer(200));
    vi.stubGlobal('fetch', fetch);
    wakeServer();
    void untilAwake();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(serverWake.get()).toBe('started');
  });

  it('waits quietly for a request the page made on its own', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error())
        .mockImplementation(() => answer(200)),
    );
    wakeServer();
    let sent = false;
    void untilAwake(true).then(() => (sent = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(serverWake.get()).toBe('none');
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent).toBe(true);
    expect(serverWake.get()).toBe('none');
  });

  it('stops holding requests if the server never answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('down'))),
    );
    wakeServer();
    let sent = false;
    void untilAwake().then(() => (sent = true));
    await vi.advanceTimersByTimeAsync(95_000);
    expect(sent).toBe(true);
    expect(serverWake.get()).toBe('none');
  });
});
