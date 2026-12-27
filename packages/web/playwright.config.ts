import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { defineConfig, devices } from '@playwright/test';

/**
 * The port the tests' dev server listens on. Not a fixed one: Windows keeps ranges of ports for itself that move from
 * one restart to the next (5173 landed in one), and nothing may listen there. So the system is asked for a free port,
 * once: the workers load this file again and find the port in the environment. Set PIXEL3D_E2E_PORT to choose it, e.g.
 * to a dev server that is already running.
 */
const port = (process.env.PIXEL3D_E2E_PORT ||= execFileSync(process.execPath, ['-e',
  "const s = require('node:net').createServer().listen(0, 'localhost', () => { process.stdout.write(String(s.address().port)); s.close(); });",
], { encoding: 'utf8' }));
const url = `http://localhost:${port}`;

export default defineConfig({
  testDir: './test/e2e',
  outputDir: '../../test-results',
  reporter: [['list']],
  timeout: 30_000,
  fullyParallel: true,
  // every page builds 3D models: with a worker for every two cores (Playwright's own count) the tests that measure time
  // fail on a big machine, so no more than four
  workers: Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2))),
  use: { baseURL: url, ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } },
  webServer: {
    command: `npx vite --config packages/web/vite.config.ts --port ${port} --strictPort`,
    cwd: '../..',
    url,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
