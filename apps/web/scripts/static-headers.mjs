// Writes dist/_headers, which a static host such as Cloudflare Pages reads. It gives pages the
// same security and caching headers the API sends when it serves the web app itself (see
// apps/api/src/web-app.ts).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const authUrl = process.env.VITE_NEON_AUTH_URL;
const connect = authUrl ? `'self' ${new URL(authUrl).origin}` : "'self' https:";

// The page wakes the API from a script in its head, so each inline script is allowed by its hash
const page = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  ([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`,
);

const policy = [
  "default-src 'self'",
  ["script-src 'self'", ...inline].join(' '),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "font-src 'self'",
  `connect-src ${connect}`,
  "media-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

writeFileSync(
  new URL('../dist/_headers', import.meta.url),
  `/*
  Content-Security-Policy: ${policy}
  Cross-Origin-Resource-Policy: same-origin
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`,
);
