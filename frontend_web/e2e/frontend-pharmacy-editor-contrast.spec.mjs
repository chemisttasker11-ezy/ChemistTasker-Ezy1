import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, name: 'Smoke Pharmacy', email: 'fixture@example.test', phone: '0730000000',
  street_address: '20 Test Road', suburb: 'Brisbane', state: 'QLD', postcode: '4000',
  can_edit: true, can_manage_staff: true, proprietor: null, abn: '51824753556', timezone: 'Australia/Brisbane' };

function channels(value) {
  const values = value.match(/[\d.]+/g)?.map(Number);
  if (!values || values.length < 3) throw new Error('Unexpected computed color: ' + value);
  const [r, g, b, opacity = 1] = values;
  const scale = value.startsWith('color(srgb') ? 255 : 1;
  return [r * scale, g * scale, b * scale, opacity];
}

function luminance(rgb) {
  const linear = rgb.slice(0, 3).map(n => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function on(background, surface) {
  const [r, g, b, a] = channels(background);
  return [r, g, b].map((c, i) => c * a + surface[i] * (1 - a));
}

function ratio(foreground, background, paper) {
  const bg = on(background, channels(paper));
  const fg = on(foreground, bg);
  const f = luminance(fg), b = luminance(bg);
  return (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05);
}

async function setup(page, mode, width, scale) {
  await page.setViewportSize({ width, height: 930 });
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), mode);
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', ws => ws.close());
  const trace = { reads: [], writes: [] };
  await installApiFixture(page, roleUsers.owner, (route, { method, path }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
    if (method === 'GET' && /\/pharmacies\/\d+\/$/.test(path)) {
      trace.reads.push(path);
      return json(route, pharmacy);
    }
    if (!['OPTIONS', 'GET'].includes(method) && path.includes('/pharmacies/')) {
      trace.writes.push(path);
      return json(route, { detail: 'Read-only synthetic scenario' }, 405);
    }
  });
  await page.goto('/dashboard/owner/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101');
  if (scale !== 100) await page.evaluate(scale => { document.documentElement.style.fontSize = scale + '%'; }, scale);
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
  const origin = page.getByRole('button', { name: 'Add proprietor details', exact: true });
  await origin.focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('dialog');
  await expect(editor.getByRole('heading', { name: 'Edit Pharmacy', exact: true })).toBeVisible();
  await expect(editor.getByRole('checkbox', { name: 'I am the proprietor pharmacist' })).toBeFocused();
  await expect(editor.getByRole('textbox', { name: 'Pharmacy Name', exact: true })).toHaveValue(pharmacy.name);
  return { editor, origin, trace };
}

for (const [mode, width, scale] of [
  ['dark', 390, 100], ['dark', 320, 130], ['light', 390, 100], ['light', 320, 130],
]) test(`owner pharmacy editor keeps nomination copy, fields and navigation legible at ${width}/${scale}% ${mode}`, async ({ page }) => {
  const { editor, origin, trace } = await setup(page, mode, width, scale);
  await expect(editor.getByText('Only needed for public pharmacist posts.', { exact: false })).toBeVisible();
  const colors = await editor.evaluate(dialog => {
    const styles = node => {
      const css = getComputedStyle(node);
      return { fg: css.color, bg: css.backgroundColor, fill: css.webkitTextFillColor, size: parseFloat(css.fontSize) };
    };
    const exact = (selector, copy) => [...dialog.querySelectorAll(selector)].find(node => node.textContent.trim().startsWith(copy));
    const field = dialog.querySelector('input[value="Smoke Pharmacy"]');
    const mobile = exact('label', 'Proprietor Australian mobile');
    const ahpra = exact('label', 'Proprietor AHPRA number');
    const outlines = dialog.querySelector('input[value="Smoke Pharmacy"] + fieldset') ??
      field.closest('.MuiOutlinedInput-root').querySelector('fieldset');
    const labelsFit = [mobile, ahpra].map(label => ({
      text: label.textContent,
      slackX: label.scrollWidth - label.clientWidth,
      slackY: label.scrollHeight - label.clientHeight,
    }));
    return { paper: styles(dialog), heading: styles(exact('h6', 'Proprietor pharmacist')),
      hint: styles(exact('p', 'Only needed for public pharmacist posts.')), self: styles(exact('.MuiFormControlLabel-label', 'I am the proprietor pharmacist')),
      value: styles(field), input: styles(field.closest('.MuiOutlinedInput-root')), label: styles(mobile),
      outline: getComputedStyle(outlines).borderTopColor, tab: styles(dialog.querySelector('[role="tab"][aria-selected="true"]')),
      next: styles(exact('.MuiDialogActions-root button', 'Next')), labelsFit };
  });
  const { paper, heading, hint, self, value, input, label, outline, tab, next, labelsFit } = colors;
  for (const [name, copy] of [['heading', heading], ['hint', hint], ['self-choice', self], ['selected tab text', tab], ['Next text', next]]) {
    expect.soft(ratio(copy.fill, copy.bg, paper.bg), `${name}: WCAG AA ordinary-text contrast`).toBeGreaterThanOrEqual(4.5);
  }
  expect.soft(ratio(value.fill, input.bg, paper.bg), 'typed field values').toBeGreaterThanOrEqual(4.5);
  expect.soft(ratio(label.fill, input.bg, paper.bg), 'unshrunk field label').toBeGreaterThanOrEqual(4.5);
  expect.soft(ratio(outline, input.bg, paper.bg), 'field boundaries').toBeGreaterThanOrEqual(3);
  if (scale === 130) {
    expect(label.size).toBeGreaterThanOrEqual(18);
    for (const label of labelsFit) {
      expect.soft(label.slackX, label.text).toBeLessThanOrEqual(1);
      expect.soft(label.slackY, label.text).toBeLessThanOrEqual(1);
    }
  }

  const paperBox = await editor.boundingBox();
  const footer = editor.locator('.MuiDialogActions-root');
  for (const button of await footer.getByRole('button').all()) {
    const boundary = await button.boundingBox();
    expect(boundary.height).toBeGreaterThanOrEqual(44);
    expect(boundary.x).toBeGreaterThanOrEqual(paperBox.x);
    expect(boundary.x + boundary.width).toBeLessThanOrEqual(paperBox.x + paperBox.width);
    expect(await button.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  }

  await expect(editor.getByRole('tab', { name: 'Basic' })).toHaveAttribute('aria-selected', 'true');
  await editor.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(editor.getByRole('tab', { name: 'Regulatory' })).toHaveAttribute('aria-selected', 'true');
  await editor.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(editor.getByRole('tab', { name: 'Basic' })).toHaveAttribute('aria-selected', 'true');
  await expect(editor.getByRole('textbox', { name: 'Pharmacy Name', exact: true })).toHaveValue(pharmacy.name);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(origin).toBeFocused();
  expect([...new Set(trace.reads)]).toEqual([expect.stringContaining('/pharmacies/101/')]);
  expect(trace.writes).toEqual([]);
});

test('dark proprietor editor passes the scoped axe contrast check', async ({ page }) => {
  test.skip(!process.env.CT_P4_AXE_JS, 'Set CT_P4_AXE_JS for local scoped accessibility.');
  const { editor } = await setup(page, 'dark', 390, 100);
  await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
  const violations = await editor.evaluate(async element => (await window.axe.run(element, {
    runOnly: ['color-contrast'],
  })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), contrast: nodes.map(node => node.any) })));
  expect(violations).toEqual([]);
});
