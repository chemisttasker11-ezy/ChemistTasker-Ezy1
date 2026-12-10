import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { preview } from 'vite';

const testRoot = dirname(fileURLToPath(import.meta.url));
const projectRoot = process.env.PLAYWRIGHT_APP_ROOT ? resolve(process.env.PLAYWRIGHT_APP_ROOT) : resolve(testRoot, '..');
const port = Number(process.env.PLAYWRIGHT_PORT || 4173);
const kioskPort = process.env.PLAYWRIGHT_KIOSK_PORT ? Number(process.env.PLAYWRIGHT_KIOSK_PORT) : undefined;
if (kioskPort !== undefined && (!Number.isInteger(kioskPort) || kioskPort <= 0 || kioskPort > 65535 || kioskPort === port)) {
  throw new Error('PLAYWRIGHT_KIOSK_PORT must be a valid port distinct from PLAYWRIGHT_PORT');
}
const kioskOrigin = kioskPort === undefined ? '' : `http://127.0.0.1:${kioskPort}`;
const viteBin = resolve(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
const playwrightCli = resolve(testRoot, 'node_modules', '@playwright', 'test', 'cli.js');

if (process.env.CT_CAPTURE_APPROVED_SOURCE_BASELINE === '1') {
  const approvedSource = '25ef200f0c32b2b6fc764a4d05a648b604038794';
  const identity = spawnSync('git', ['-C', projectRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  const sourceClean = spawnSync('git', ['-C', projectRoot, 'diff', '--quiet', 'HEAD', '--', 'src', '../shared-core/src']);
  if (sourceClean.status !== 0 || identity.status !== 0 || identity.stdout.trim() !== approvedSource
      || projectRoot === resolve(testRoot, '..') || !process.argv.includes('--update-snapshots')) {
    throw new Error('Approved-source capture requires the separate immutable main worktree and explicit snapshot capture');
  }
  console.log(`APPROVED_APPEARANCE_SOURCE=${approvedSource}`);
}

const env = {
  ...process.env,
  PLAYWRIGHT_PORT: String(port),
  PLAYWRIGHT_HERMETIC: '1',
  PLAYWRIGHT_KIOSK_ORIGIN: kioskOrigin,
  // Route fixtures use the same-origin API used by the browser deployment.
  VITE_API_URL: '/api/v1',
  // Exercise the actual cross-origin Next/Vite URL builder, not same-origin fallback.
  VITE_PUBLIC_SITE_URL: process.env.VITE_PUBLIC_SITE_URL || 'http://127.0.0.1:3000',
  EXPECTED_NEXT_ORIGIN: process.env.EXPECTED_NEXT_ORIGIN || process.env.VITE_PUBLIC_SITE_URL || 'http://127.0.0.1:3000',
};

const build = spawnSync(process.execPath, [viteBin, 'build'], {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

if (kioskOrigin) {
  // The dashboard /kiosk route is not the packaged renderer. Build it independently
  // with the acceptance profile and same-origin API fixtures (never a hosted API).
  const kioskBuild = spawnSync(process.execPath, ['scripts/build-kiosk-ui.mjs'], {
    cwd: projectRoot,
    env: { ...env, KIOSK_BUILD_PROFILE: 'acceptance', VITE_API_URL: `${kioskOrigin}/api/v1`, VITE_API_BASE_URL: kioskOrigin },
    stdio: 'inherit',
  });
  if (kioskBuild.status !== 0) process.exit(kioskBuild.status ?? 1);
  // The packaged-kiosk specs skip without this; point them at the build above.
  env.CT_KIOSK_STATIC_DIRECTORY ||= resolve(projectRoot, 'dist-kiosk');
}

// Browser route mocks answer before the server sees a request, so this only catches
// unmocked same-origin API calls, which would otherwise reach the dev proxy or index.html.
const unmockedApi = {
  name: 'hermetic-unmocked-api',
  configurePreviewServer(previewServer) {
    previewServer.middlewares.use('/api', (req, res) => {
      const detail = `Unmocked API request in hermetic e2e: ${req.method} ${req.originalUrl}`;
      console.error(`[hermetic] ${detail}`);
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ detail }));
    });
  },
};

const server = await preview({
  root: projectRoot,
  plugins: [unmockedApi],
  preview: { host: '127.0.0.1', port, strictPort: true },
});
let kioskServer;
try {
  if (kioskOrigin) {
    kioskServer = await preview({
      root: projectRoot,
      appType: 'mpa',
      plugins: [unmockedApi],
      build: { outDir: 'dist-kiosk' },
      preview: { host: '127.0.0.1', port: kioskPort, strictPort: true, proxy: {} },
    });
  }
} catch (error) {
  await server.close();
  throw error;
}

const runner = spawn(process.execPath, [playwrightCli, 'test', '--config=playwright.config.mjs', ...process.argv.slice(2)], {
  cwd: testRoot,
  env,
  stdio: 'inherit',
});

const exitCode = await new Promise((resolveExit) => {
  runner.once('exit', (code) => resolveExit(code ?? 1));
});

await Promise.race([
  Promise.all([server.close(), kioskServer?.close()]),
  new Promise((resolveClose) => setTimeout(resolveClose, 2_000)),
]);
process.exit(exitCode);
