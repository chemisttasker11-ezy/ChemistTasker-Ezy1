import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const root = new URL('../../../', import.meta.url);
const text = value => value == null || typeof value === 'boolean' ? '' : typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(text).join(' ') : text(value.props?.children);
function learning(platform) {
  const engine = createHookScheduler(), calls = []; let nodes = [];
  const api = { publicContent: { listArticles(payload) { const pending = deferred(); calls.push({ payload, ...pending }); return pending.promise; } },
    marketplace: { getListingOptions: async () => ({ role_code: 'EXPLORER', role_label: 'New to pharmacy' }) } };
  const props = name => ({ __esModule: true, default: name });
  const mocks = {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': Object.fromEntries(['Box', 'Button', 'ButtonBase', 'Card', 'InputAdornment', 'Skeleton', 'Stack', 'TextField', 'Tooltip', 'Typography'].map(name => [name, name])),
    'lucide-react': Object.fromEntries(['ArrowUpRight', 'BookOpenCheck', 'Clock3', 'GraduationCap', 'Newspaper', 'Search', 'Users', 'RefreshCw'].map(name => [name, name])),
    '../../../config/api': { chemistTaskerApi: api }, '@/lib/chemisttasker-api': { chemistTaskerApi: api },
    '../../../components/ui/PageHeader': props('PageHeader'), '../../../components/ui/IconTile': props('IconTile'),
    '../../../components/dashboard/DashboardContentState': props('DashboardContentState'),
    '../../../components/social/socialFormat': { safeWebHref: value => value || null }, '@/lib/hub': { safeWebUrl: value => value || null },
    '@/shared/session-provider': { useSession: () => ({ status: 'authenticated', user: { id: 9, role: 'EXPLORER' } }) },
    'next/link': props('Link'), './learning.module.css': { __esModule: true, default: {} },
  };
  const path = platform === 'vite' ? 'frontend_web/src/pages/dashboard/sidebar/LearningMaterialsPage.tsx' : 'frontend_web/landing_next/app/(public)/learning/page.tsx';
  const source = readFileSync(new URL(path, root), 'utf8').replaceAll('import.meta.env.VITE_PUBLIC_SITE_URL', "'https://synthetic.example.test'");
  const code = ts.transpileModule(source, { fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function('require', 'exports', 'window', code)(id => {
    if (!(id in mocks)) throw new Error(`Unexpected import ${id}`); return mocks[id];
  }, exports, { location: { origin: 'https://synthetic.example.test' } });
  const settle = async () => { nodes = await engine.settle(exports.default); };
  return { engine, calls, settle, get nodes() { return nodes; }, get text() { return JSON.stringify(nodes); },
    async resolve(index, value) { calls[index].resolve(value); await settle(); },
    async reject(index) { calls[index].reject(new Error('Synthetic offline')); await settle(); },
  };
}
for (const platform of ['vite', 'next']) {
  test(`${platform}: actual learning page keeps Career resources and Explorer pathway with working article links`, async () => {
    const h = learning(platform); await h.settle(); assert.equal(h.calls[0].payload.topic, 'career');
    await h.resolve(0, { results: [{ id: 1, title: 'First Pharmacy Role', kind: 'blog', slug: 'first-pharmacy-role', excerpt: 'Career guidance', read_minutes: 3 }], next: null });
    assert.match(h.text, /Career discovery and pharmacy pathways/); assert.match(h.text, /First Pharmacy Role/);
    assert.ok(h.nodes.some(node => node.props.href?.endsWith('/blog/first-pharmacy-role'))); h.engine.unmount();
  });
  test(`${platform}: unavailable Career resources have retry recovery distinct from the empty published list`, async () => {
    const unavailable = platform === 'vite' ? /can't load right now/ : /We couldn't load learning resources/;
    const h = learning(platform); await h.settle(); await h.reject(0); assert.match(h.text, unavailable);
    assert.doesNotMatch(h.text, /No learning resources/);
    if (platform === 'vite') h.nodes.find(node => node.type === 'DashboardContentState' && node.props.kind === 'error').props.onAction();
    else {
      assert.ok(h.nodes.some(node => node.props.role === 'alert'));
      assert.ok(h.nodes.some(node => node.props.href === '/blog' && text(node).includes('Browse the journal')));
      h.nodes.find(node => node.type === 'button' && text(node).includes('Try again')).props.onClick();
    }
    await h.settle(); assert.equal(h.calls[1].payload.topic, 'career'); await h.resolve(1, { results: [], next: null });
    assert.match(h.text, /No learning resources/); assert.doesNotMatch(h.text, unavailable); h.engine.unmount();
  });
}
