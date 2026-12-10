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
    let sequence = 0, generation = 0, sessionListener, initialCategory = '';
    const mocks = {
        react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
        'next/link': { default: 'Link' }, 'next/navigation': { useRouter: () => ({ replace: (...args) => navigation.push(args) }) },
        'lucide-react': new Proxy({}, { get: (_, key) => String(key) }),
        '@/shared/browser-session': { getSessionGeneration: () => generation, watchSession: listener => { sessionListener = listener; return () => { sessionListener = null; }; } },
        '@/lib/marketplace-image-url': { marketplaceImageUrl: () => undefined },
        '@/lib/chemisttasker-api': { chemistTaskerApi: { marketplace: { listListings(query) {
            const gate = deferred(); calls.push({ query, ...gate }); return gate.promise;
        } } } },
    };
    vm.runInNewContext(code, {
        module, exports: module.exports, URL, URLSearchParams, Intl, AbortController,
        window: { location: { href: 'https://fixture.example/marketplace#browse' },
            setTimeout(fn) { timers.set(++sequence, fn); return sequence; },
            clearTimeout(id) { timers.delete(id); },
        },
        require(name) { assert.ok(name in mocks, name); return mocks[name]; },
    });
    return { calls, navigation, changeRouteCategory: value => { initialCategory = value; }, changeAccount: () => { generation++; sessionListener?.(); }, unmount: h.unmount, async render() {
        const Component = () => jsx(module.exports.default, { initialCategory });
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

test('a confirmed refusal offers a token-free support path instead of retry or empty results', async () => {
    const app = mount();
    await app.render();
    app.calls[0].reject(Object.assign(new Error('private fixture refusal'), { status: 403 }));
    const tree = await app.render();
    const alert = alerts(tree)[0];
    assert.match(text(alert), /Marketplace listings are unavailable/);
    assert.doesNotMatch(text(alert), /private fixture refusal|Try again|No listings/);
    assert.equal(text(status(tree)), '');
    const support = tree.find(node => node.props?.href === '/contact');
    assert.equal(support?.props.referrerPolicy, 'no-referrer');
    assert.equal(text(support), 'Contact support');
    assert.equal(app.calls.length, 1);
    app.unmount();
});

const rows = (count, start = 1, prefix = 'Listing') => Array.from({ length: count }, (_, index) =>
    ({ id: start + index, title: prefix + ' ' + (start + index) }));
const titles = tree => tree.filter(node => node.type === 'article').map(text);
const button = (tree, title) => tree.find(node => node.type === 'button' && text(node) === title);
const category = (tree, value) => tree.find(node => node.type === 'select').props.onChange({ target: { value } });
const nextLink = 'http://backend.fixture.invalid/api/v1/marketplace/listings/?page=2';

test('loads the 25th approved listing through the same filters, preserving cached cards and retrying a rejected page', async () => {
    const app = mount();
    let tree = await app.render();
    category(tree, 'workwear');
    await app.render();
    app.calls[0].resolve({ count: 24, results: rows(24, 900, 'Old first page') });
    app.calls[1].resolve({ count: 25, next: nextLink + '&category=workwear', results: rows(24) });
    tree = await app.render();
    assert.equal(titles(tree).length, 24);
    assert.ok(!titles(tree).some(title => title.includes('Old first page')));
    const more = button(tree, 'Load more listings');
    assert.ok(more, 'server-advertised page 2 is reachable');
    more.props.onClick(); more.props.onClick();
    assert.equal(app.calls.length, 3);
    assert.equal(app.calls[2].query.page, 2);
    assert.equal(app.calls[2].query.category, 'workwear');

    app.calls[2].reject(Error('private page failure'));
    tree = await app.render();
    assert.equal(titles(tree).length, 24);
    assert.equal(text(alerts(tree)[0]), "We couldn't load more listings.");
    assert.doesNotMatch(text(alerts(tree)[0]), /private page failure/);
    button(tree, 'Try loading more again').props.onClick();
    assert.equal(app.calls[3].query.page, 2);
    assert.equal(app.calls[3].query.category, 'workwear');
    app.calls[3].resolve({ count: 25, next: nextLink + '&category=workwear',
        results: [{ id: 24, title: 'Listing 24' }, { id: 25, title: 'Listing 25' }, { id: '25', title: 'Duplicate listing 25' }] });
    tree = await app.render();
    assert.equal(titles(tree).length, 25);
    assert.ok(titles(tree).some(title => title.includes('Listing 25')));
    assert.equal(text(status(tree)), '25 approved listings; 25 shown');
    assert.equal(alerts(tree).length, 0);
    assert.equal(button(tree, 'Load more listings'), undefined);
    app.unmount();
});

test('discards old filter and account responses and validates the continuation scope', async () => {
    const app = mount();
    await app.render();
    app.calls[0].resolve({ count: 26, next: nextLink, results: rows(24) });
    let tree = await app.render();
    const more = button(tree, 'Load more listings'); assert.ok(more, 'server-advertised page 2 is reachable');
    more.props.onClick();
    category(tree, 'workwear');
    app.calls[1].resolve({ count: 26, next: null, results: rows(2, 25, 'Old append') });
    tree = await app.render();
    assert.equal(titles(tree).length, 0);
    assert.equal(app.calls[2].query.category, 'workwear');
    app.calls[2].resolve({ count: 2, next: nextLink + '&category=workwear', results: rows(1, 30, 'New category') });
    tree = await app.render();
    button(tree, 'Load more listings').props.onClick();
    app.changeAccount();
    app.calls[3].resolve({ count: 2, next: null, results: rows(1, 31, 'Old account append') });
    tree = await app.render();
    assert.ok(!titles(tree).some(title => title.includes('Old account append')));
    assert.equal(app.calls[4].query.category, 'workwear');
    assert.equal(app.calls[4].query.page, undefined);
    category(tree, 'books-study'); await app.render();
    app.calls[5].resolve({ count: 2, next: 'https://wrong.fixture.invalid/api/v1/marketplace/reports/?page=2&category=books-study', results: rows(1, 40, 'Books') });
    tree = await app.render();
    assert.ok(titles(tree).some(title => title.includes('Books 40')));
    assert.equal(button(tree, 'Load more listings'), undefined);
    category(tree, 'pharmacy-stock'); await app.render();
    app.calls[6].resolve({ count: 2, next: nextLink + '&category=workwear', results: rows(1, 41, 'Stock') });
    tree = await app.render();
    assert.ok(titles(tree).some(title => title.includes('Stock 41')));
    assert.ok(!titles(tree).some(title => /Old append|New category/.test(title)));
    assert.equal(button(tree, 'Load more listings'), undefined);
    assert.equal(app.calls.length, 7);
    app.unmount();
});

test('category URL catch-up keeps current cards; an externally changed category starts a fresh list', async () => {
    const app = mount();
    let tree = await app.render();
    category(tree, 'workwear');
    await app.render();
    app.calls[1].resolve({ count: 25, next: nextLink + '&category=workwear', results: rows(24) });
    tree = await app.render();
    assert.equal(titles(tree).length, 24);

    app.changeRouteCategory('workwear');
    tree = await app.render();
    assert.equal(titles(tree).length, 24, 'the Next router echo must not erase current data');
    assert.ok(button(tree, 'Load more listings'));
    assert.equal(app.calls.length, 2);

    app.changeRouteCategory('books-study');
    tree = await app.render();
    assert.equal(titles(tree).length, 0);
    assert.equal(app.calls[2].query.category, 'books-study');
    app.calls[2].resolve({count: 1, results: rows(1, 80, 'Books')});
    tree = await app.render();
    assert.ok(titles(tree).some(title => title.includes('Books 80')));
    app.unmount();
});
