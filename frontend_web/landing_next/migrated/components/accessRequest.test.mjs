import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props, key) => ({ type, props: props || {}, key });
const plain = value => JSON.parse(JSON.stringify(value));
const flatten = (node, out = []) => {
  if (Array.isArray(node)) node.forEach(child => flatten(child, out));
  else if (node && typeof node === 'object') { out.push(node); flatten(node.props?.children, out); }
  return out;
};
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join(' ') : words(node?.props?.children || '');
function compile(file, modules, globals = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports,
    require(id) { if (!(id in modules)) throw Error('Unexpected import: ' + id); return modules[id]; },
    ...globals,
  });
  return module.exports;
}
const authDomain = compile(new URL('../../../../shared-core/src/domains/auth/accessRequest.ts', import.meta.url), {});

function form(options = {}) {
  const slots = [], effects = [], calls = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, update => { slots[i].value = typeof update === 'function' ? update(slots[i].value) : update; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useEffect(fn) { const i = cursor++; if (!(i in slots)) { slots[i] = {}; effects.push(() => { slots[i].cleanup = fn(); }); } },
    useMemo: fn => fn(),
  };
  const online = { onLine: true };
  const component = compile(new URL('./PublicContactFormSection.tsx', import.meta.url), {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': new Proxy({}, { get: (_, key) => String(key) }),
    'react-google-recaptcha': { __esModule: true, default: 'ReCAPTCHA' },
    '@chemisttasker/shared-core': { contactSupport: async payload => {
      calls.push(plain(payload));
      return options.send?.(payload);
    } },
  }, { navigator: online, window: { location: { href: 'https://site.test/contact' } }, process: { env: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: options.captchaKey } } }).default;
  const props = { title: 'Request access', subtitle: 'Review requested', authenticated: true,
    defaultName: 'Alex', defaultEmail: 'alex@example.test', defaultSubject: 'Access request',
    defaultMessage: 'Please review my access.', successMessage: 'Request submitted; permissions unchanged.', ...options.props };
  const render = () => { cursor = 0; const nodes = flatten(component(props)); while (effects.length) effects.shift()(); return nodes; };
  const submit = () => render().find(n => n.props.component === 'form').props.onSubmit({ preventDefault() {} });
  const fill = (label, value) => render().find(n => n.props.label === label).props.onChange({ target: { value } });
  return { render, submit, fill, calls, online, props, unmount: () => slots.forEach(s => s.cleanup?.()) };
}

test('authenticated access request deliberately submits once without a CAPTCHA token or permission grant', async () => {
  let resolve;
  const app = form({ send: () => new Promise(yes => { resolve = yes; }) });
  assert.equal(app.render().filter(n => n.type === 'ReCAPTCHA').length, 0);
  assert.equal(app.calls.length, 0);
  const first = app.submit();
  await app.submit();
  assert.equal(app.calls.length, 1);
  assert.deepEqual(app.calls[0], { name: 'Alex', email: 'alex@example.test', phone: '', subject: 'Access request', message: 'Please review my access.', source: 'web', page_url: 'https://site.test/contact' });
  assert.ok(app.render().filter(n => n.type === 'TextField').every(n => n.props.disabled));
  resolve({ id: 1 }); await first;
  assert.ok(app.render().some(n => n.type === 'Alert' && words(n).includes('permissions unchanged')));
});

test('anonymous contact still requires configured CAPTCHA and a completed challenge', async () => {
  const unavailable = form({ props: { authenticated: false } });
  await unavailable.submit();
  assert.equal(unavailable.calls.length, 0);
  assert.equal(unavailable.render().find(n => n.props.type === 'submit').props.disabled, true);
  const app = form({ captchaKey: 'test-key', props: { authenticated: false } });
  await app.submit();
  assert.equal(app.calls.length, 0);
  app.render().find(n => n.type === 'ReCAPTCHA').props.onChange('synthetic-token');
  await app.submit();
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].captcha_token, 'synthetic-token');
});

test('unavailable bot check offers email with no draft data and cannot send the form', async () => {
  for (const captchaKey of [undefined, 'test-key']) {
    const app = form({ captchaKey, props: { authenticated: false } });
    app.fill('Message', 'Private synthetic draft');
    if (captchaKey) {
      const widget = app.render().find(n => n.type === 'ReCAPTCHA');
      widget.props.onChange('stale-token');
      widget.props.onErrored();
    }
    const tree = app.render();
    assert.equal(tree.find(n => n.props.href?.startsWith('mailto:'))?.props.href, 'mailto:info@chemisttasker.com');
    assert.equal(tree.find(n => n.props.type === 'submit').props.disabled, true);
    assert.equal(tree.find(n => n.props.label === 'Message').props.value, 'Private synthetic draft');
    await app.submit();
    assert.equal(app.calls.length, 0);
    if (captchaKey) {
      app.render().find(n => n.type === 'ReCAPTCHA').props.onChange('fresh-token');
      assert.ok(app.render().some(n => n.props.href === 'mailto:info@chemisttasker.com'));
      await app.submit();
      assert.equal(app.calls[0].captcha_token, 'fresh-token');
    }
  }
  assert.ok(form().render().some(n => n.props.href === 'mailto:info@chemisttasker.com'));
});

test('offline, a temporary session check failure and server refusal retain the edited request for retry', async () => {
  let refuse = true;
  const app = form({ send: async () => { if (refuse) throw Error('Try again'); } });
  app.fill('Message', 'Please review my roster access for tomorrow.');
  app.online.onLine = false; await app.submit();
  assert.equal(app.calls.length, 0);
  app.online.onLine = true; app.props.submissionDisabled = true; await app.submit();
  assert.equal(app.calls.length, 0);
  assert.ok(app.render().some(n => n.props.href === 'mailto:info@chemisttasker.com'));
  app.props.submissionDisabled = false; await app.submit();
  assert.ok(app.render().some(n => n.type === 'Alert' && words(n).includes('Try again')));
  assert.ok(app.render().some(n => n.props.href === 'mailto:info@chemisttasker.com'));
  assert.equal(app.render().find(n => n.props.label === 'Message').props.value, 'Please review my roster access for tomorrow.');
  refuse = false; await app.submit();
  assert.equal(app.calls.length, 2);
  assert.equal(app.calls[1].message, 'Please review my roster access for tomorrow.');
});

test('a late receipt after unmount does not set success or clear another form draft', async () => {
  let resolve;
  const app = form({ send: () => new Promise(yes => { resolve = yes; }) });
  app.fill('Message', 'Pending account A request');
  const pending = app.submit();
  app.unmount(); resolve({ id: 1 }); await pending;
  assert.equal(app.render().find(n => n.props.label === 'Message').props.value, 'Pending account A request');
  assert.equal(app.render().some(n => n.type === 'Alert' && n.props.severity === 'success'), false);
});

test('Next contact context excludes query secrets and isolates account/path changes while keeping a same-user draft key', () => {
  const session = { status: 'authenticated', user: { id: 1, email: 'alex@example.test' }, reload: async () => {} };
  const params = new URLSearchParams({ request: 'access', path: '/dashboard/owner?token=secret#private' });
  const Contact = compile(new URL('../pages/Contact.tsx', import.meta.url), {
    react: { Suspense: 'Suspense' }, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/navigation': { useSearchParams: () => params },
    '@chemisttasker/shared-core': { authDomain },
    '../../shared/session-provider': { useSession: () => session },
    '../components/PublicContactFormSection': { __esModule: true, default: 'ContactForm' },
  }, { window: { location: { origin: 'https://site.test' } } }).default;
  const render = () => { const child = Contact().props.children; return flatten(child.type(child.props)); };
  session.status = 'loading';
  assert.equal(render().find(n => n.type === 'ContactForm').props.submissionDisabled, true);
  session.status = 'authenticated';
  const initial = render().find(n => n.type === 'ContactForm');
  assert.equal(initial.props.defaultMessage, 'Please review my access to /dashboard/owner.\n\nI need access because: ');
  assert.equal(initial.props.pageUrl, 'https://site.test/contact');
  session.status = 'unavailable';
  const retry = render().find(n => n.type === 'ContactForm');
  assert.equal(retry.key, initial.key);
  assert.equal(retry.props.submissionDisabled, true);
  session.status = 'authenticated'; session.user = { id: 2, email: 'new@example.test' };
  const changed = render().find(n => n.type === 'ContactForm');
  assert.notEqual(changed.key, initial.key);
  assert.equal(changed.props.defaultEmail, 'new@example.test');
});

test('F21 Next wrong-audience hub explains the audience with no support request, and anonymous visitors still sign in', () => {
  const session = { status: 'authenticated', user: { id: 1 }, reload: async () => {} };
  const Notice = compile(new URL('../../app/hubs/access-notice.tsx', import.meta.url), {
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'next/link': { __esModule: true, default: 'Link' },
    '@/shared/session-provider': { useSession: () => session },
    '@/shared/browser-session': { loginHref: path => '/login?next=' + encodeURIComponent(path) },
  }).default;
  let tree = flatten(Notice({ hub: 'pharmacist', path: '/hubs/pharmacist?secret=hidden' }));
  assert.match(words(tree[0]).replace(/\s+/g, ' ').replace(/ \./g, '.'), /This hub is for pharmacists\. You can still read and share/);
  assert.equal(tree.some(n => n.type === 'Link' && String(n.props.href).startsWith('/contact')), false);
  assert.doesNotMatch(words(tree[0]), /request access|support/i);
  session.status = 'anonymous'; session.user = null;
  tree = flatten(Notice({ hub: 'pharmacist', path: '/hubs/pharmacist' }));
  assert.equal(tree.find(n => n.type === 'Link').props.href, '/login?next=%2Fhubs%2Fpharmacist');
});

test('F21 Next support actions stay only on account-level pages: unverified hub poster, no workspace, publishing', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const community = read('../../app/hubs/community-client.tsx');
  assert.match(community, /canInteract\?<p>Complete profile verification[^<]*<Link href=\{authDomain\.accessRequestHref\(`\/hubs\/\$\{hub\}`\)\}>contact support<\/Link>/);
  const dashboard = read('../../app/dashboard/page.tsx');
  assert.match(dashboard, /Your account has no workspace yet\. Contact support/);
  assert.match(dashboard, /accessRequestHref\('\/dashboard'\)\}>Contact support<\/Link>/);
  assert.match(read('../../app/content/workspace.tsx'), /accessRequestHref\('\/content'\)/);
});
