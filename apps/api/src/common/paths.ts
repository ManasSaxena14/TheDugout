import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The API package's own folder, found by walking up to its package.json. Code may run from the
// compiled tree (dist/…) or from a single bundled file (dist-bundle/main.mjs), so paths to presets
// and migrations are resolved from here rather than from wherever the code happens to sit.
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      try {
        if (
          (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name ===
          '@leagueforge/api'
        ) {
          return dir;
        }
      } catch {
        // Not readable; keep looking
      }
    }
    dir = dirname(dir);
  }
  throw new Error('Cannot find the API package folder');
}

export const API_ROOT = findRoot();
export const apiPath = (...parts: string[]) => join(API_ROOT, ...parts);
