// The Web theme uses the logo palette from shared-core (owner decision, 11 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const theme = readFileSync(new URL('./sleekTheme.tsx', import.meta.url), 'utf8');
const brand = readFileSync(new URL('../../../shared-core/src/constants/brandIdentity.ts', import.meta.url), 'utf8');

test('primary.main is the logo violet and secondary is the logo magenta', () => {
  assert.match(brand, /violet: '#421CAD'/);
  assert.match(theme, /600: '#421CAD'/);
  assert.match(theme, /primary: \{ main: primary\[600\]/);
  assert.match(theme, /secondary: \{ main: "#CD06BA"/);
});

test('old brand values are gone from the theme', () => {
  assert.doesNotMatch(theme, /06214A|5222B8|D600C8|43199B/i);
});
