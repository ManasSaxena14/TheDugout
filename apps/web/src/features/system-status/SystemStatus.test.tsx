import type { ReadinessReport } from '@leagueforge/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SystemStatus } from './SystemStatus';
import { POLL_INTERVAL_MS, REQUEST_TIMEOUT_MS } from './useReadiness';

const healthy: ReadinessReport = {
  status: 'ok',
  node: 'api-1',
  checkedAt: '2026-01-01T00:00:00.000Z',
  dependencies: {
    postgres: { status: 'up', latencyMs: 4 },
    redis: { status: 'up', latencyMs: 1 },
  },
};
const degraded: ReadinessReport = {
  ...healthy,
  status: 'unavailable',
  dependencies: { ...healthy.dependencies, redis: { status: 'down', latencyMs: 2000 } },
};

const fetchMock = vi.fn<typeof fetch>();
const respond = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const summary = () => screen.getByRole('status').textContent;

describe('SystemStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lists each dependency once the report arrives', async () => {
    respond(healthy);
    render(<SystemStatus />);
    expect(summary()).toBe('Checking services');

    await advance(0);

    expect(summary()).toBe('All services operational');
    expect(screen.getByText('Up · 4 ms')).toBeTruthy();
    expect(screen.getByText('Up · 1 ms')).toBeTruthy();
  });

  it('shows which dependency is down from a 503 report', async () => {
    respond(degraded, 503);
    render(<SystemStatus />);
    await advance(0);

    expect(summary()).toBe('Some services are down');
    expect(screen.getByText('Down')).toBeTruthy();
  });

  it.each([
    ['an error page', 500, { message: 'boom' }],
    ['a malformed report', 200, { status: 'ok' }],
  ])('treats %s as unreachable', async (_case, status, body) => {
    respond(body, status);
    render(<SystemStatus />);
    await advance(0);

    expect(summary()).toBe('The server cannot be reached');
  });

  it('recovers on the next poll', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    respond(healthy);
    render(<SystemStatus />);
    await advance(0);
    expect(summary()).toBe('The server cannot be reached');

    await advance(POLL_INTERVAL_MS);

    expect(summary()).toBe('All services operational');
  });

  it('gives up on a request that never answers', async () => {
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    render(<SystemStatus />);

    await advance(REQUEST_TIMEOUT_MS);

    expect(summary()).toBe('The server cannot be reached');
  });

  it('stops polling after it is removed', async () => {
    respond(healthy);
    const view = render(<SystemStatus />);
    await advance(0);

    view.unmount();
    await advance(POLL_INTERVAL_MS * 3);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
