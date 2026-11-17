import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const viewerRoot = import.meta.dirname;
const refreshScript = resolve(viewerRoot, 'scripts', 'refresh_runs.py');
const python = resolve(viewerRoot, '..', '.venv313', 'bin', 'python');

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
  plugins: [refreshRuns()],
}));
