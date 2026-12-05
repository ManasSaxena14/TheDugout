import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from './support/app.js';

const TOKEN = 'scrape-token-for-tests-only';
let t: TestApp;

beforeAll(async () => {
  t = await startTestApp({ METRICS_TOKEN: TOKEN, NODE_ID: 'metrics-node' });
});

afterAll(async () => {
  await t?.close();
});

const scrape = (authorization?: string) =>
  t.app.inject({
    method: 'GET',
    url: '/api/metrics',
    headers: authorization ? { authorization } : {},
  });

describe('metrics', () => {
  it('needs the scrape token when one is set', async () => {
    expect((await scrape()).statusCode).toBe(401);
    expect((await scrape('Bearer wrong-token-of-same-size!')).statusCode).toBe(401);
  });

  it('reports request timings by route template, labelled with the node', async () => {
    await t.app.inject({ method: 'GET', url: '/api/health/live' });
    await t.app.inject({ method: 'GET', url: '/api/orgs/6f1c7a52-0000-4000-8000-000000000000' });
    const response = await scrape(`Bearer ${TOKEN}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    const body = response.body;
    const line = body
      .split('\n')
      .find(
        (row) =>
          row.startsWith('lf_http_request_duration_seconds_count{') &&
          row.includes('route="/api/health/live"'),
      );
    expect(line).toContain('node="metrics-node"');
    expect(line).toContain('status="2xx"');
    // An ID in a path never becomes a label
    expect(body).not.toContain('6f1c7a52');
    expect(body).toContain('route="/api/orgs/:orgId"');
    for (const name of ['lf_bids_total', 'lf_event_backlog', 'lf_live_connections']) {
      expect(body).toContain(`# TYPE ${name}`);
    }
  });
});
