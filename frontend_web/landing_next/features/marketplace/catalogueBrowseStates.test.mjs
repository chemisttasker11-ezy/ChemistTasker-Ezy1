import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, deferred, jsx } from '../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const source = fs.readFileSync(new URL('../../app/(public)/marketplace/marketplace-catalogue.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
} }).outputText;

function mount() {
    const h = createHookScheduler(), module = { exports: {} }, calls = [], navigation = [], timers = new Map();
    let sequence = 0;
    const mocks = {
        react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
        'next/link': { default: 'Link' }, 'next/navigation': { useRouter: () => ({ replace: (...args) => navigation.push(args) }) },
        'lucide-react': new Proxy({}, { get: (_, key) => String(key) }),
        '@/lib/marketplace-image-url': { marketplaceImageUrl: () => undefined },
        '@/lib/chemisttasker-api': { chemistTaskerApi: { marketplace: { listListings(query) {
            const gate = deferred(); calls.push({ query, ...gate }); return gate.promise;
        } } } },
    };
    vm.runInNewContext(code, {
        module, exports: module.exports, URL, Intl, AbortController,
        window: { location: { href: 'https://fixture.example/marketplace#browse' },
            setTimeout(fn) { timers.set(++sequence, fn); return sequence; },
            clearTimeout(id) { timers.delete(id); },
        },
        require(name) { assert.ok(name in mocks, name); return mocks[name]; },
    });
    return { calls, navigation, unmount: h.unmount, async render() {
        const Component = module.exports.default;
        await h.settle(Component);
        for (const [id, fn] of timers) { timers.delete(id); fn(); }
        return h.settle(Component);
    } };
}

const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
    : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : '';
const status = tree => tree.find(node => node.props?.role === 'status');
const alerts = tree => tree.filter(node => node.props?.role === 'alert');

test('public catalogue settles errors and distinguishes an empty catalogue from filtered zero', async () => {
    const app = mount();
    let tree = await app.render();
    assert.match(text(status(tree)), /Checking approved listings/);
    assert.equal(alerts(tree).length, 0);
    assert.ok(tree.some(node => node.props?.['aria-label'] === 'Loading marketplace listings'));

    app.calls[0].reject(Error('private-synthetic transport error'));
    tree = await app.render();
    assert.equal(text(status(tree)), '');
    assert.equal(alerts(tree).length, 1);
    assert.match(text(alerts(tree)[0]), /We couldn't load listings/);
    assert.doesNotMatch(text(alerts(tree)[0]), /private-synthetic/);
    assert.ok(!tree.some(node => node.props?.['aria-label'] === 'Loading marketplace listings'));

    tree.find(node => node.type === 'button' && text(node).includes('Try again')).props.onClick();
    tree = await app.render();
    assert.equal(app.calls.length, 2);
    assert.match(text(status(tree)), /Checking approved listings/);
    app.calls[1].resolve({ count: 0, results: [] });
    tree = await app.render();
    assert.match(text(status(tree)), /0 approved listings/);
    assert.equal(alerts(tree).length, 0);
    assert.ok(tree.some(node => node.type === 'h3' && text(node) === 'No listings yet.'));

    tree.find(node => node.type === 'select').props.onChange({ target: { value: 'workwear' } });
    tree = await app.render();
    assert.equal(app.calls[2].query.category, 'workwear');
    assert.equal(app.navigation[0][0], '/marketplace?category=workwear#browse');
    app.calls[2].resolve({ count: 0, results: [] });
    tree = await app.render();
    assert.ok(tree.some(node => node.type === 'h3' && text(node) === 'No listings match your filters.'));
    assert.ok(tree.some(node => node.type === 'button' && text(node).includes('Clear filters')));
    app.unmount();
});
