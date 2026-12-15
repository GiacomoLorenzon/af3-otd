import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { spawn, execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const viewerRoot = import.meta.dirname;
const refreshScript = resolve(viewerRoot, 'scripts', 'refresh_runs.py');
const python = resolve(viewerRoot, '..', '.venv313', 'bin', 'python');

// Keep expensive CPU evaluations off the startup path and run one at a time.
function inspection(server) {
  let queue = Promise.resolve();
  const script = resolve(viewerRoot, 'scripts/consistency.py');
  server.middlewares.use('/api/consistency', (req, res, next) => {
    const match = /^\/([a-zA-Z0-9_-]+)--(validation|test)_(epoch\d+_k\d+)\/([a-zA-Z0-9_-]+)$/.exec(req.url);
    if (!match || req.method !== 'GET') return next();
    const [, model, split, epoch, protein] = match;
    const source = resolve(viewerRoot, '../runs', model, split + '_evaluations', epoch, 'samples', '00_' + protein + '.npz');
    const folder = resolve(viewerRoot, 'node_modules/.cache/inspection', model, split, epoch);
    const cache = resolve(folder, protein + '.json');
    queue = queue.then(async () => {
      if (res.destroyed) return;
      res.setHeader('Content-Type', 'application/json');
      const sample = await stat(source).catch(() => null);
      if (!sample) return res.end('null');
      const saved = await stat(cache).catch(() => null);
      if (saved && saved.mtimeMs > Math.max(sample.mtimeMs, (await stat(script)).mtimeMs,
        (await stat(resolve(viewerRoot, '../src/af3_otd/geometry/evaluation.py'))).mtimeMs)) {
        res.end(await readFile(cache));
        return;
      }
      const { stdout } = await promisify(execFile)(python, [script, source], {
        maxBuffer: 8 * 1024 * 1024, env: { ...process.env, JAX_PLATFORMS: 'cpu', OPENBLAS_NUM_THREADS: '1' },
      });
      await mkdir(folder, { recursive: true });
      await writeFile(cache, stdout);
      res.end(stdout);
    }).catch(error => { console.error(error); res.statusCode = 500; res.end('null'); });
  });
}

function refreshRuns() {
  let active = null;
  return {
    name: 'refresh-evaluated-runs',
    configureServer(server) {
      server.middlewares.use('/api/refresh-runs', (request, response) => {
        response.setHeader('Content-Type', 'application/json');
        if (request.method === 'GET') {
          response.end(JSON.stringify({ available: true, running: Boolean(active) }));
          return;
        }
        if (request.method !== 'POST') {
          response.statusCode = 405;
          response.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        if (active) {
          response.statusCode = 409;
          response.end(JSON.stringify({ error: 'A refresh is already running' }));
          return;
        }

        const child = spawn(python, [refreshScript], { cwd: viewerRoot });
        active = child;
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.stderr.on('data', (chunk) => { output += chunk; });
        child.on('error', (error) => {
          active = null;
          response.statusCode = 500;
          response.end(JSON.stringify({ error: error.message }));
        });
        child.on('close', async (code) => {
          active = null;
          if (response.writableEnded) return;
          if (code !== 0) {
            response.statusCode = 500;
            response.end(JSON.stringify({ error: output.trim() || `Refresh exited with code ${code}` }));
            return;
          }
          response.end(JSON.stringify({ ok: true, message: output.trim().split('\n').at(-1) }));
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: mode === 'demo' ? '/af3-otd/' : '/',
  publicDir: mode === 'demo' ? 'public-demo' : 'public',
  plugins: [refreshRuns(), { name: 'inspection', configureServer: inspection, configurePreviewServer: inspection }],
}));
