import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props });
function flatten(node, result = []) {
  if (Array.isArray(node)) node.forEach(child => flatten(child, result));
  else if (node && typeof node === 'object') {
    result.push(node);
    flatten(node.props.children, result);
  }
  return result;
}

function mount({ key, send } = {}) {
  const module = { exports: {} };
  const slots = [], calls = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: initial };
      return [slots[i].value, write => {
        slots[i].value = typeof write === 'function' ? write(slots[i].value) : write;
      }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
  };
  const mui = new Proxy({ styled: () => () => 'CtaButton' }, { get: (target, name) => target[name] ?? name });
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': mui,
    '@chemisttasker/shared-core': {
      contactSupport(payload) { calls.push(payload); return send?.(payload); },
    },
    'react-google-recaptcha': { __esModule: true, default: 'ReCAPTCHA' },
  };
  const source = readFileSync(new URL('./PublicContactFormSection.tsx', import.meta.url), 'utf8')
    .replace('import.meta.env.VITE_RECAPTCHA_SITE_KEY', 'fixtureCaptchaKey');
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, fixtureCaptchaKey: key,
    require(id) { if (!(id in imports)) throw new Error('Unexpected import: ' + id); return imports[id]; },
    window: { location: { href: 'https://example.test/pricing/organization' } },
  });
  const render = () => {
    cursor = 0;
    return flatten(module.exports.default({ title: 'Ask about pricing', subtitle: 'Synthetic enquiry',
      defaultSubject: 'Pricing', source: 'web-org-pricing' }));
  };
  const field = label => render().find(n => n.props.label === label);
  const fill = (label, value) => field(label).props.onChange({ target: { value } });
  fill('Full Name', 'Synthetic Tester');
  fill('Email', 'tester@example.test');
  fill('Message', 'Edited synthetic draft');
  return { calls, field, render, widget: () => render().find(n => n.type === 'ReCAPTCHA'),
    button: () => render().find(n => n.type === 'CtaButton'),
    email: () => render().find(n => n.props.href?.startsWith('mailto:')),
  };
}

test('missing bot check leaves a plain email link and preserves the draft with no submission', async () => {
  const app = mount();
  assert.equal(app.email()?.props.href, 'mailto:info@chemisttasker.com');
  assert.equal(app.button().props.disabled, true);
  await app.button().props.onClick();
  assert.equal(app.calls.length, 0);
  assert.equal(app.field('Message').props.value, 'Edited synthetic draft');
});

test('widget error prevents submission with stale token; recovery accepts a new one only once', async () => {
  let resolve;
  const app = mount({ key: 'synthetic-key', send: () => new Promise(yes => { resolve = yes; }) });
  assert.equal(app.email(), undefined);
  app.widget().props.onChange('stale');
  app.widget().props.onErrored();
  assert.equal(app.email()?.props.href, 'mailto:info@chemisttasker.com');
  assert.equal(app.button().props.disabled, true);
  await app.button().props.onClick();
  assert.equal(app.calls.length, 0);
  app.widget().props.onChange('fresh');
  assert.equal(app.email(), undefined);
  const submit = app.button().props.onClick;
  const pending = submit();
  await submit();
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].captcha_token, 'fresh');
  assert.equal(app.calls[0].source, 'web-org-pricing');
  assert.equal(app.calls[0].message, 'Edited synthetic draft');
  resolve();
  await pending;
});
