// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../../functions/api/[[path]].js';

const env = { API_ORIGIN: 'https://api.example.test' };

describe('the static host forwarding to the API', () => {
  afterEach(() => vi.unstubAllGlobals());

  const forward = async (request) => {
    const upstream = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', upstream);
    await onRequest({ request, env });
    return upstream.mock.calls[0][0];
  };

  it('keeps the path, query, method, headers and body', async () => {
    const sent = await forward(
      new Request('https://site.example.test/api/orgs?page=2', {
        method: 'POST',
        headers: { authorization: 'Bearer t', origin: 'https://site.example.test' },
        body: '{"name":"x"}',
      }),
    );
    expect(sent.url).toBe('https://api.example.test/api/orgs?page=2');
    expect(sent.method).toBe('POST');
    expect(sent.headers.get('authorization')).toBe('Bearer t');
    expect(sent.headers.get('origin')).toBe('https://site.example.test');
    expect(await sent.text()).toBe('{"name":"x"}');
  });

  it("passes on the visitor's address, not one the visitor claims", async () => {
    const sent = await forward(
      new Request('https://site.example.test/api/health/live', {
        headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1' },
      }),
    );
    expect(sent.headers.get('x-forwarded-for')).toBe('203.0.113.7');
  });

  it('says so when the API address is missing', async () => {
    const request = new Request('https://site.example.test/api/health/live');
    expect((await onRequest({ request, env: {} })).status).toBe(500);
  });
});
