// Runs LeagueForge the way it is deployed: several API nodes behind Nginx, one public address.
//
//   npm run cluster                     3 nodes on 4001-4003, Nginx on 8080
//   npm run cluster -- --nodes 5 --port 9000
//
// Needs a build (npm run build), PostgreSQL and Redis from .env, and nginx on the PATH.
// Stop one node to watch the others take over:  kill -TERM <pid from the table>
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    nodes: { type: 'string', default: '3' },
    port: { type: 'string', default: '8080' },
    'base-port': { type: 'string', default: '4001' },
  },
});
const count = Number(values.nodes);
const port = Number(values.port);
const basePort = Number(values['base-port']);
if (!Number.isInteger(count) || count < 1 || count > 16) fail('--nodes must be 1 to 16');

const api = join(root, 'apps/api/dist-bundle/main.mjs');
const web = join(root, 'apps/web/dist');
if (!existsSync(api) || !existsSync(join(web, 'index.html'))) fail('Build first: npm run build');
if (spawnSync('nginx', ['-v']).error) fail('nginx is not on the PATH');

const runDir = join(root, '.cluster');
rmSync(runDir, { recursive: true, force: true });
mkdirSync(runDir, { recursive: true });

const origin = `http://localhost:${port}`;
const children = new Map();
let stopping = false;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function pipe(child, label) {
  for (const stream of [child.stdout, child.stderr]) {
    let pending = '';
    stream.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) if (line) console.log(`${label.padEnd(6)} ${line}`);
    });
  }
}

function startNode(index) {
  const id = `api-${index + 1}`;
  const child = spawn(process.execPath, ['--env-file-if-exists=.env', api], {
    cwd: root,
    env: {
      ...process.env,
      NODE_COMPILE_CACHE: join(root, 'apps/api/dist-bundle/.cache'),
      PORT: String(basePort + index),
      HOST: '127.0.0.1',
      NODE_ID: id,
      // Nginx is the only client, and it overwrites X-Forwarded-For with the caller's address
      TRUST_PROXY: 'true',
      APP_ORIGIN: origin,
      SHUTDOWN_DRAIN_MS: process.env.SHUTDOWN_DRAIN_MS ?? '2000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipe(child, id);
  child.on('exit', (code, signal) => {
    children.delete(id);
    if (!stopping) console.log(`${id.padEnd(6)} exited (${signal ?? code}); the others carry on`);
    if (stopping && children.size === 0) process.exit(0);
  });
  children.set(id, child);
  return { id, port: basePort + index, pid: child.pid };
}

async function waitReady(node) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${node.port}/api/health/ready`);
      if (response.ok) return;
    } catch {
      // Not listening yet
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`${node.id} did not become ready; check DATABASE_URL and REDIS_URL in .env`);
}

function stopAll() {
  if (stopping) return;
  stopping = true;
  console.log('\nStopping: nodes drain, then exit');
  for (const child of children.values()) child.kill('SIGTERM');
  setTimeout(() => process.exit(1), 20_000).unref();
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

const nodes = Array.from({ length: count }, (_, index) => startNode(index));
try {
  await Promise.all(nodes.map(waitReady));
} catch (error) {
  console.error(error.message);
  stopAll();
}

const config = readFileSync(join(root, 'deploy/nginx/nginx.conf.template'), 'utf8')
  .replaceAll('{{RUN_DIR}}', runDir)
  .replaceAll('{{WEB_ROOT}}', web)
  .replaceAll('{{LISTEN_PORT}}', String(port))
  .replaceAll(
    '{{UPSTREAM_SERVERS}}',
    nodes
      .map((node) => `    server 127.0.0.1:${node.port} max_fails=1 fail_timeout=5s;`)
      .join('\n'),
  );
writeFileSync(join(runDir, 'nginx.conf'), config);

const nginx = spawn(
  'nginx',
  ['-p', runDir, '-c', join(runDir, 'nginx.conf'), '-g', 'daemon off;'],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
pipe(nginx, 'nginx');
nginx.on('exit', (code) => {
  children.delete('nginx');
  if (!stopping) {
    console.error(`nginx exited (${code}); see ${join(runDir, 'error.log')}`);
    stopAll();
  } else if (children.size === 0) process.exit(0);
});
children.set('nginx', nginx);

writeFileSync(join(runDir, 'nodes.json'), JSON.stringify({ origin, nodes }, null, 2));
console.log(`\nLeagueForge on ${origin}, served by ${count} API nodes`);
console.table(nodes.map(({ id, port: nodePort, pid }) => ({ node: id, port: nodePort, pid })));
