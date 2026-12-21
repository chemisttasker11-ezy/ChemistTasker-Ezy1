const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { jsx, createHookScheduler, load } = require('./m4-notification-harness.cjs');

const routes = load('components/shell/sharedMoreRoutes.ts', {});
const mkTab = (name, extra = {}) => ({ name, label: name, ...extra });
const workerTabs = [mkTab('dashboard'), mkTab('shifts/index'), mkTab('chat'), mkTab('more')];

function setup(persona = 'pharmacist') {
  const engine = createHookScheduler();
  let activeRegistration;
  const scope = { pathname: `/${persona}/more`, user: { id: 8, role: 'PHARMACIST' }, generation: 1, missing: false };
  const react = {
    ...engine.react,
    createContext: () => ({ Provider: ({ value, children }) => { activeRegistration = value; return children; } }),
  };
  const presses = [];
  let pendingGuard;
  const footer = load('components/shell/SharedMoreFooter.tsx', {
    react, './sharedMoreRoutes': routes,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': {
      usePathname: () => scope.pathname, useRouter: () => ({ dismissTo: href => presses.push(href) }),
      useSegments: () => scope.missing ? ['+not-found'] : scope.pathname.split('/').filter(Boolean),
    },
    '@/context/AuthContext': { useAuth: () => ({ user: scope.user, isLoading: false }) },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useGuardedNavigation: () => leave => { pendingGuard = leave; } },
    '@/utils/authSession': { getSessionGeneration: () => scope.generation, watchSessionGeneration: () => () => {} },
    './ShellContext': { tabPath: tab => tab.name.replace(/(^|\/)index$/, '') },
    './ShellTabBar': { ShellTabBar: 'Footer' },
  });
  const app = () => jsx(footer.SharedMoreFooterProvider, { children: jsx('OriginalRouterStack') });
  const render = async () => {
    const nodes = await engine.settle(app);
    assert.ok(nodes.some(node => node.type === 'OriginalRouterStack'), 'the canonical stack was not replaced');
    return nodes.find(node => node.type === 'Footer')?.props;
  };
  return {
    scope, render, presses,
    open: (destination, tabs = workerTabs) => { activeRegistration(destination, tabs); scope.pathname = destination; },
    confirm: () => pendingGuard?.(),
  };
}

test('shared More tool keeps exactly the originating shell tabs and guards leaving', async () => {
  const app = setup();
  assert.equal(await app.render(), undefined, 'the persona shell already has its own footer');
  app.open('/finance');
  let footer = await app.render();
  assert.deepEqual(Array.from(footer.tabs, item => item.name), workerTabs.map(item => item.name));
  assert.equal(footer.currentName, 'shared-more-tool');
  app.scope.pathname = '/finance/expenses';
  footer = await app.render();
  footer.onNavigate(footer.tabs[1]);
  assert.deepEqual(app.presses, [], 'do not navigate while discard is unanswered');
  app.confirm();
  assert.deepEqual(app.presses, ['/pharmacist/shifts']);
  app.scope.pathname = '/pharmacist/shifts';
  assert.equal(await app.render(), undefined, 'no double footer');
  app.scope.pathname = '/finance';
  assert.equal(await app.render(), undefined, 'a later unrelated deep link does not inherit the previous tool footer');
});

test('secure handoffs and scanners omit the footer, and stale account/session actions do nothing', async () => {
  const app = setup();
  await app.render();
  app.open('/marketplace');
  const footer = await app.render();
  app.scope.pathname = '/marketplace/new/photos';
  assert.equal(await app.render(), undefined);
  app.scope.pathname = '/marketplace';
  assert.ok(await app.render());
  footer.onNavigate(footer.tabs[0]);
  app.scope.user = { id: 99, role: 'EXPLORER' };
  app.scope.generation += 1;
  assert.equal(await app.render(), undefined);
  app.confirm();
  assert.deepEqual(app.presses, []);
  app.scope.pathname = '/settings/mobile';
  assert.equal(await app.render(), undefined);
  for (const route of ['/share/scan', '/attendance-pin', '/login', '/mobile-verify', '/marketplace/ethical/inventory/scan', '/finance/invoices/8/payment']) {
    assert.equal(routes.isSharedMoreScreen(route), false, route);
  }
  assert.equal(routes.isSharedMoreScreen('/share/saved'), true);
});

test('nested marketplace write wizards keep existing full-screen navigation', async () => {
  const app = setup('owner');
  await app.render();
  app.open('/marketplace');
  assert.ok(await app.render());
  for (const path of [
    '/marketplace/ethical/listings/new',
    '/marketplace/ethical/listings/new/s8',
    '/marketplace/ethical/inventory/import',
    '/marketplace/ethical/inventory/import/review?id=42',
  ]) {
    assert.equal(routes.isSharedMoreScreen(path), false, path);
    app.scope.pathname = path;
    assert.equal(await app.render(), undefined, path);
  }
  for (const path of ['/marketplace/ethical/listings', '/marketplace/ethical/inventory']) {
    app.scope.pathname = path;
    assert.ok(await app.render(), path);
  }
});

test('uses the delegated admin tab target without manufacturing extra tabs', async () => {
  const app = setup('admin');
  await app.render();
  app.open('/manager/roster', [
    mkTab('index'), mkTab('post-shift', { sharedToolHref: '/admin/52/post-shift' }), mkTab('more'),
  ]);
  let footer = await app.render();
  assert.equal(footer.tabs.length, 3);
  footer.onNavigate(footer.tabs[1]);
  app.confirm();
  assert.deepEqual(app.presses, ['/admin/52/post-shift']);
  app.scope.missing = true;
  footer = await app.render();
  assert.equal(footer, undefined, 'unmatched routes keep their normal recovery');
});

test('More uses the root footer handoff, which stays inside the app lock and auth gates', () => {
  const read = relative => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
  assert.match(read('components/shell/MoreScreen.tsx'), /registerMoreOrigin\?\.\(item\.route, shell\.tabs\);\s*shell\.navigate\(item\.route\)/);
  assert.match(read('app/_layout.tsx'), /<GuardedRootContent>[\s\S]*<SharedMoreFooterProvider>[\s\S]*<AuthGate \/>[\s\S]*<\/SharedMoreFooterProvider>[\s\S]*<\/GuardedRootContent>/);
});
