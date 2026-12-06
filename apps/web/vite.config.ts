import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The API's port comes from the project's .env file, never from this process's environment:
// tools that start the web server often set PORT to the web server's own port
function apiPort(): string {
  const envFile = new URL('../../.env', import.meta.url);
  if (!existsSync(envFile)) return '4000';
  return parseEnv(readFileSync(envFile, 'utf8')).PORT ?? '4000';
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // One .env at the project root configures both the API and the web app
  envDir: fileURLToPath(new URL('../..', import.meta.url)),
  // Same origin in development, so no cross-origin configuration is needed
  server: { proxy: { '/api': { target: `http://127.0.0.1:${apiPort()}`, ws: true } } },
  // The content security policy allows fonts from the site only, so small font files stay files
  // instead of being inlined as data URLs the browser would refuse
  build: { assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined) },
  test: { environment: 'jsdom' },
});
