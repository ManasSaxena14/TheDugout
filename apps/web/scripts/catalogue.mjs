// Writes dist/catalogue.json, the ready-made leagues the landing page shows, so a static host can
// serve it while the API is still asleep. It runs the API's own preset reader, so the two agree.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const api = new URL('../../api/', import.meta.url);
// esbuild is the API's dependency; a clean install does not put it where this folder looks
const { build } = createRequire(new URL('package.json', api))('esbuild');
const outfile = fileURLToPath(new URL('dist-bundle/catalogue.mjs', api));

await build({
  stdin: {
    contents: `import { PresetsService } from './src/auctions/presets.service.ts';
      export const catalogue = new PresetsService().catalogue();`,
    resolveDir: fileURLToPath(api),
    loader: 'ts',
  },
  tsconfig: fileURLToPath(new URL('tsconfig.json', api)),
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  outfile,
  logLevel: 'warning',
});
const { catalogue } = await import(pathToFileURL(outfile).href);
if (catalogue.presets.length === 0) throw new Error('No presets were found to publish');
await writeFile(new URL('../dist/catalogue.json', import.meta.url), JSON.stringify(catalogue));
