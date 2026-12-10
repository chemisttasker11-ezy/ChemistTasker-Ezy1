// P4-294 #9b: dark-mode borders of the OTP boxes and the saved-availability day cue must reach 3:1 (WCAG 1.4.11)
// against the surface they sit on. Values come from the components' own StyleSheet entries evaluated with the
// real dark tokens, not from the token-pair table.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

function darkTokens() {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  sandbox.require = (name) => {
    if (name === 'react-native') return { Platform: { OS: 'ios' } };
    if (name === 'expo-secure-store') return { getItem: () => 'dark' };
    throw Error('Unmocked tokens dependency ' + name);
  };
  vm.runInNewContext(transpile(fs.readFileSync(path.join(root, 'constants', 'tokens.ts'), 'utf8')), sandbox);
  return sandbox.module.exports;
}
const dark = darkTokens();
assert.equal(dark.isDark, true);

// Evaluates the named entries of the file's `styles = StyleSheet.create({...})` with the dark tokens in scope.
function styleEntries(file, names) {
  const sf = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
  let literal;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'styles' && node.initializer && ts.isCallExpression(node.initializer)) {
      literal = node.initializer.arguments[0];
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.ok(literal && ts.isObjectLiteralExpression(literal), `${file}: styles = StyleSheet.create({...})`);
  const out = {};
  for (const name of names) {
    const prop = literal.properties.find(row => ts.isPropertyAssignment(row) && row.name.getText(sf) === name);
    assert.ok(prop, `${file}: styles.${name}`);
    const sandbox = { module: { exports: {} }, ...dark };
    vm.runInNewContext(transpile(`module.exports = (${prop.initializer.getText(sf)});`), sandbox);
    out[name] = sandbox.module.exports;
  }
  return out;
}

function rgba(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const fn = /^rgba?\(([^)]+)\)$/i.exec(value);
  assert.ok(fn, `colour ${value}`);
  const parts = fn[1].split(',').map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}
// Paint `top` over the opaque colour `under`.
function over(top, under) {
  const [r, g, b, a] = rgba(top), base = rgba(under);
  assert.equal(base[3], 1, `${under} must be opaque`);
  const mix = [r, g, b].map((c, i) => Math.round(c * a + base[i] * (1 - a)));
  return `#${mix.map(c => c.toString(16).padStart(2, '0')).join('')}`;
}
function luminance(value) {
  const [r, g, b] = rgba(value).slice(0, 3).map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('OTP code boxes: every state border reaches 3:1 against the dark auth card they sit on', () => {
  const s = styleEntries('components/AuthLayout.tsx', ['card', 'otpBox', 'otpBoxFilled', 'otpBoxActive', 'otpBoxInvalid', 'otpBoxDisabled']);
  const card = s.card.backgroundColor;
  for (const [state, extra] of [['empty', {}], ['filled', s.otpBoxFilled], ['active', s.otpBoxActive], ['invalid', s.otpBoxInvalid], ['disabled', s.otpBoxDisabled]]) {
    const box = { ...s.otpBox, ...extra };
    // React Native paints the border over the box's own fill, which itself sits on the card.
    const border = over(box.borderColor, over(box.backgroundColor, card));
    const value = ratio(border, card);
    assert.ok(value >= 3, `${state}: border ${box.borderColor} renders ${border} on card ${card} = ${value.toFixed(2)}:1`);
  }
});

test('saved-availability day cue reaches 3:1 against the dark calendar it sits on (availability screen and Talent pitch)', () => {
  const screen = styleEntries('roles/shared/availability/SetAvailabilityScreen.tsx', ['calendarPanel', 'calendarCellSaved']);
  const pitch = styleEntries('roles/shared/talent-board/components/PitchDialog.tsx', ['calendarCell', 'calendarCellSaved']);
  const cases = [
    // The availability day cell has no fill of its own; it shows the calendar panel.
    ['SetAvailabilityScreen', screen.calendarCellSaved.borderColor, screen.calendarPanel.backgroundColor],
    ['PitchDialog', pitch.calendarCellSaved.borderColor, pitch.calendarCell.backgroundColor],
  ];
  for (const [where, borderColor, surface] of cases) {
    const value = ratio(over(borderColor, surface), surface);
    assert.ok(value >= 3, `${where}: saved border ${borderColor} on ${surface} = ${value.toFixed(2)}:1`);
  }
  // The saved cue must also differ from an ordinary day's border, or "Saved" is invisible.
  assert.notEqual(pitch.calendarCellSaved.borderColor, pitch.calendarCell.borderColor);
});
