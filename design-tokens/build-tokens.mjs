// Builds ChemistTasker design tokens (DTCG JSON + theme.css) from the brand primitives.
// Method: OKLCH ramps (brandkit skill), brand hexes kept exact, WCAG checked in light and dark.
// Run: node design-tokens/build-tokens.mjs   (writes chemisttasker.tokens.json, theme.css, contrast-report.md)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- colour maths (sRGB <-> OKLCH) ----------
const toLin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const rgbToHex = rgb => '#' + rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
function rgbToOklch(rgb) {
  const [r, g, b] = rgb.map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
function oklchToRgb([L, C, H]) {
  const A = C * Math.cos(H * Math.PI / 180), B = C * Math.sin(H * Math.PI / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toGam);
}
const inGamut = rgb => rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);
function fitGamut([L, C, H]) { // reduce chroma until the colour is displayable
  let c = C;
  while (c > 0 && !inGamut(oklchToRgb([L, c, H]))) c -= 0.002;
  return rgbToHex(oklchToRgb([L, Math.max(0, c), H]));
}
const lum = hex => { const [r, g, b] = hexToRgb(hex).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// ---------- primitives ----------
const BRAND = { violet: '#5222B8', navy: '#06214A', magenta: '#D600C8', cyan: '#00BDD2', blue: '#008DDB' };
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const L_TARGET = [0.97, 0.93, 0.86, 0.77, 0.67, 0.555, 0.48, 0.40, 0.32, 0.24, 0.15]; // 500 at 0.555 so non-brand 500s pass 4.5:1 as text

function ramp(hex) {
  const [Lb, Cb, Hb] = rgbToOklch(hexToRgb(hex));
  // brand colour replaces the nearest step exactly
  let anchor = 0; L_TARGET.forEach((t, i) => { if (Math.abs(t - Lb) < Math.abs(L_TARGET[anchor] - Lb)) anchor = i; });
  const out = {};
  STEPS.forEach((step, i) => {
    if (i === anchor) { out[step] = hex.toUpperCase(); return; }
    const L = L_TARGET[i];
    // consistent chroma, tapered at the very light and very dark ends so tints stay clean
    const taper = L > 0.9 ? 0.25 + (0.97 - L) * 4 : L < 0.25 ? 0.6 : 1;
    out[step] = fitGamut([L, Cb * Math.min(1, taper), Hb]);
  });
  return { scale: out, anchor: STEPS[anchor] };
}
function neutralRamp() { // cool slate tinted toward navy's hue
  const [, , H] = rgbToOklch(hexToRgb(BRAND.navy));
  const out = {};
  STEPS.forEach((step, i) => { out[step] = fitGamut([L_TARGET[i], i < 2 ? 0.006 : 0.025, H]); });
  return out;
}
const ramps = Object.fromEntries(Object.entries(BRAND).map(([k, v]) => [k, ramp(v)]));
const neutral = neutralRamp();

// ---------- semantic (designed, not inverted) ----------
const light = {
  'surface.page': '#F5F8FC', 'surface.card': '#FFFFFF', 'surface.raised': '#FFFFFF', 'surface.subtle': '#F7F8FC',
  'text.primary': BRAND.navy, 'text.secondary': '#59677E', 'text.muted': '#63708C', 'text.link': '#3C18A8', 'text.on-action': '#FFFFFF',
  'border.default': '#E6EAF2', 'border.strong': '#818EA6',
  'action.primary': BRAND.violet, 'action.primary-hover': '#43199B', 'action.destructive': '#B42318',
  'focus.ring': '#3C18A8',
  'feedback.success.fg': '#17663A', 'feedback.success.bg': '#E4F5EA',
  'feedback.warning.fg': '#8A4B00', 'feedback.warning.bg': '#FDF0D9',
  'feedback.error.fg': '#B42318', 'feedback.error.bg': '#FDE8E7',
  'feedback.info.fg': '#0369A1', 'feedback.info.bg': '#E7F0FF',
  'avatar.fg': '#FFFFFF', 'avatar.bg': BRAND.violet,
};
const dark = {
  'surface.page': '#08111F', 'surface.card': '#101A2D', 'surface.raised': '#142036', 'surface.subtle': '#0D1626',
  'text.primary': '#EAF1FF', 'text.secondary': '#A9B8D3', 'text.muted': '#8E9BB5', 'text.link': '#B9A5F5', 'text.on-action': '#0B0F1F',
  'border.default': '#26324A', 'border.strong': '#5A6884',
  'action.primary': '#8B6CF0', 'action.primary-hover': '#A08AF3', 'action.destructive': '#F7A39B',
  'focus.ring': '#B9A5F5',
  'feedback.success.fg': '#8EE0B3', 'feedback.success.bg': '#13301F',
  'feedback.warning.fg': '#F6C77E', 'feedback.warning.bg': '#33240C',
  'feedback.error.fg': '#F7A39B', 'feedback.error.bg': '#3A1714',
  'feedback.info.fg': '#8CC6F5', 'feedback.info.bg': '#0F2638',
  'avatar.fg': '#0B0F1F', 'avatar.bg': '#B9A5F5',
};

// Required pairs (fail the build) and their minimums.
const PAIRS = [
  ['text.primary', 'surface.page', 4.5], ['text.primary', 'surface.card', 4.5],
  ['text.secondary', 'surface.card', 4.5], ['text.secondary', 'surface.page', 4.5], ['text.secondary', 'surface.subtle', 4.5],
  ['text.muted', 'surface.card', 4.5], ['text.link', 'surface.card', 4.5], ['text.link', 'surface.page', 4.5],
  ['text.on-action', 'action.primary', 4.5], ['text.on-action', 'action.primary-hover', 4.5],
  ['border.strong', 'surface.card', 3], ['border.strong', 'surface.page', 3],
  ['focus.ring', 'surface.card', 3], ['focus.ring', 'surface.page', 3],
  ['feedback.success.fg', 'feedback.success.bg', 4.5], ['feedback.warning.fg', 'feedback.warning.bg', 4.5],
  ['feedback.error.fg', 'feedback.error.bg', 4.5], ['feedback.info.fg', 'feedback.info.bg', 4.5],
  ['avatar.fg', 'avatar.bg', 4.5], ['action.primary', 'surface.card', 3],
];

// ---------- scales ----------
const space = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64];
const radius = { sm: 6, control: 10, card: 16, banner: 24, pill: 999 };
const shadow = {
  '1': '0 8px 24px rgba(6,33,74,0.06)', '2': '0 16px 40px rgba(6,33,74,0.10)', '3': '0 25px 60px rgba(6,33,74,0.14)',
};
const type = { // size/line-height, weight, family
  display: [56, 60, 600, 'display'], h1: [30, 36, 600, 'display'], h2: [22, 28, 600, 'display'], h3: [18, 24, 500, 'display'],
  'body-lg': [16, 24, 400, 'body'], body: [15, 22, 400, 'body'], 'body-sm': [13, 18, 400, 'body'],
  label: [13, 16, 500, 'body'], caption: [12, 16, 500, 'body'], figure: [28, 32, 600, 'body'], button: [15, 20, 600, 'body'],
};
const motion = { fast: '150ms', base: '200ms', slow: '250ms', ease: 'cubic-bezier(0.2, 0, 0, 1)', exit: 'cubic-bezier(0.4, 0, 1, 1)' };

// ---------- emit ----------
const tok = (value, type) => ({ $value: value, $type: type });
const dtcg = {
  $description: 'ChemistTasker design tokens. Generated by design-tokens/build-tokens.mjs from docs/brand-guidelines.md and docs/frontend/VISUAL_SYSTEM.md. Do not edit by hand.',
  primitive: {
    color: {
      ...Object.fromEntries(Object.entries(ramps).map(([k, r]) => [k, Object.fromEntries(STEPS.map(s => [s, tok(r.scale[s], 'color')]))])),
      neutral: Object.fromEntries(STEPS.map(s => [s, tok(neutral[s], 'color')])),
    },
    space: Object.fromEntries(space.map(v => [v, tok(`${v}px`, 'dimension')])),
    radius: Object.fromEntries(Object.entries(radius).map(([k, v]) => [k, tok(`${v}px`, 'dimension')])),
    shadow: Object.fromEntries(Object.entries(shadow).map(([k, v]) => [k, tok(v, 'shadow')])),
    font: { display: tok(['Outfit', 'Inter', 'Segoe UI', 'Arial', 'sans-serif'], 'fontFamily'), body: tok(['Inter', 'Segoe UI', 'Arial', 'sans-serif'], 'fontFamily') },
    motion: Object.fromEntries(Object.entries(motion).map(([k, v]) => [k, tok(v, k.startsWith('e') ? 'cubicBezier' : 'duration')])),
  },
  semantic: {
    light: Object.fromEntries(Object.entries(light).map(([k, v]) => [k, tok(v, 'color')])),
    dark: Object.fromEntries(Object.entries(dark).map(([k, v]) => [k, tok(v, 'color')])),
  },
  typography: Object.fromEntries(Object.entries(type).map(([k, [size, lh, w, f]]) => [k, tok({ fontFamily: `{primitive.font.${f}}`, fontSize: `${size}px`, lineHeight: `${lh}px`, fontWeight: w }, 'typography')])),
};

const cssVar = k => `--ct-${k.replace(/\./g, '-')}`;
const css = [
  '/* ChemistTasker theme. Generated by design-tokens/build-tokens.mjs. Do not edit by hand. */',
  ':root {',
  ...Object.entries(ramps).flatMap(([k, r]) => STEPS.map(s => `  --ct-${k}-${s}: ${r.scale[s]};`)),
  ...STEPS.map(s => `  --ct-neutral-${s}: ${neutral[s]};`),
  ...space.map(v => `  --ct-space-${v}: ${v}px;`),
  ...Object.entries(radius).map(([k, v]) => `  --ct-radius-${k}: ${v}px;`),
  ...Object.entries(shadow).map(([k, v]) => `  --ct-shadow-${k}: ${v};`),
  ...Object.entries(motion).map(([k, v]) => `  --ct-motion-${k}: ${v};`),
  "  --ct-font-display: 'Outfit', 'Inter', 'Segoe UI', Arial, sans-serif;",
  "  --ct-font-body: 'Inter', 'Segoe UI', Arial, sans-serif;",
  ...Object.entries(type).map(([k, [size, lh, w, f]]) => `  --ct-type-${k}: ${w} ${size}px/${lh}px var(--ct-font-${f});`),
  ...Object.entries(light).map(([k, v]) => `  ${cssVar(k)}: ${v};`),
  '}',
  '[data-theme="dark"] {',
  ...Object.entries(dark).map(([k, v]) => `  ${cssVar(k)}: ${v};`),
  '  --ct-shadow-1: none; --ct-shadow-2: none; --ct-shadow-3: none;',
  '}',
  '@media (prefers-reduced-motion: reduce) { :root { --ct-motion-fast: 0ms; --ct-motion-base: 100ms; --ct-motion-slow: 100ms; } }',
  '',
].join('\n');

const rows = [];
let failures = 0;
for (const [theme, set] of [['light', light], ['dark', dark]]) {
  for (const [fg, bg, min] of PAIRS) {
    const r = contrast(set[fg], set[bg]);
    const ok = r >= min; if (!ok) failures++;
    rows.push(`| ${theme} | ${fg} on ${bg} | ${set[fg]} / ${set[bg]} | ${r.toFixed(2)} | ${min} | ${ok ? 'pass' : '**FAIL**'} |`);
  }
}
const rampRows = Object.entries(ramps).map(([k, r]) => `| ${k} | ${r.anchor} | ${STEPS.map(s => r.scale[s]).join(' ')} | 500 on white ${contrast(r.scale[500], '#FFFFFF').toFixed(2)}, 600 on white ${contrast(r.scale[600], '#FFFFFF').toFixed(2)} |`);
const report = [
  '# ChemistTasker token contrast report',
  '', 'Generated by `design-tokens/build-tokens.mjs`. Required pairs fail the build below their minimum.', '',
  '| Theme | Pair | Values | Ratio | Minimum | Result |', '| --- | --- | --- | --- | --- | --- |', ...rows,
  '', '## Ramps (OKLCH, brand colour kept exact at its anchor step)', '',
  '| Ramp | Brand anchor | 50 → 950 | Checks |', '| --- | --- | --- | --- |', ...rampRows, '',
].join('\n');

writeFileSync(path.join(here, 'chemisttasker.tokens.json'), JSON.stringify(dtcg, null, 2) + '\n');
writeFileSync(path.join(here, 'theme.css'), css);
writeFileSync(path.join(here, 'contrast-report.md'), report);
console.log(`tokens written; ${PAIRS.length * 2} required pairs checked, ${failures} failing`);
if (failures) process.exit(1);
