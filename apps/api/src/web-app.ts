import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Env } from './config/env.js';

// Serves the built web app from the same origin as the API, so a single process is a complete
// deployment: no CORS, and the live socket shares the page's origin. Files under /assets carry a
// content hash and are cached for good; every other path that is not the API gets index.html.
// Text assets are sent precompressed when the browser accepts it.
export async function serveWebApp(app: NestFastifyApplication, env: Env): Promise<void> {
  if (!env.WEB_DIST) return;
  const root = resolve(env.WEB_DIST);
  const indexFile = resolve(root, 'index.html');
  if (!existsSync(indexFile)) throw new Error(`WEB_DIST has no index.html: ${root}`);
  const index = readFileSync(indexFile);
  // The page wakes the API from a script in its head, before the app has loaded. Each inline
  // script is allowed by its own hash, so nothing else written into the page can run.
  const inline = [...index.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, body]) =>
      `'sha256-${createHash('sha256')
        .update(body ?? '')
        .digest('base64')}'`,
  );

  // Pages get their own policy; API responses keep the strict one set by helmet
  const auth = new URL(env.NEON_AUTH_URL).origin;
  const pagePolicy = [
    "default-src 'self'",
    ["script-src 'self'", ...inline].join(' '),
    // Inline style attributes carry team colours and motion values
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${auth}`,
    "media-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  const fastify = app.getHttpAdapter().getInstance();
  await app.register(fastifyStatic, {
    root,
    prefix: '/',
    wildcard: false,
    index: false,
    // The web build writes Brotli and gzip copies beside each text asset
    preCompressed: true,
    setHeaders: (response, path) => {
      void response.header(
        'cache-control',
        path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
  fastify.addHook('onSend', (request, reply, payload, done) => {
    if (!request.url.startsWith('/api/')) {
      void reply.header('content-security-policy', pagePolicy);
      void reply.header('cross-origin-resource-policy', 'same-origin');
    }
    done(null, payload);
  });
  fastify.get('/*', (request, reply) => {
    if (request.url.startsWith('/api/') || request.url === '/api') {
      return reply.status(404).send({
        error: { code: 'not_found', message: 'Not found', requestId: request.id },
      });
    }
    return reply.header('cache-control', 'no-cache').type('text/html').send(index);
  });
}
