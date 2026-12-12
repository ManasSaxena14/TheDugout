// Cloudflare Pages runs this for every /api/* request when the web app is hosted there. The page
// loads from the edge at once, while the API, which may be asleep, is reached through here. The
// browser still sees one origin, so there is no CORS and the live socket works unchanged.
export async function onRequest({ request, env }) {
  if (!env.API_ORIGIN) return new Response('API_ORIGIN is not set', { status: 500 });
  const { pathname, search } = new URL(request.url);
  // Method, headers, body and a WebSocket upgrade all carry over from the original request
  const forwarded = new Request(new URL(pathname + search, env.API_ORIGIN), request);
  // The API records and rate limits by visitor address, which would otherwise be Cloudflare's.
  // Set rather than appended, so a visitor cannot choose what the API reads.
  const visitor = request.headers.get('cf-connecting-ip');
  if (visitor) forwarded.headers.set('x-forwarded-for', visitor);
  return fetch(forwarded, { redirect: 'manual' });
}
