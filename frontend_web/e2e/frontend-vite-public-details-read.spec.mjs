import { expect, test } from '@playwright/test';
import { json } from './support/apiFixture.mjs';

const org = { id: 301, name: 'Banksia Pharmacy Group', slug: 'banksia-pharmacy-group', about: 'Synthetic community pharmacy profile.', cover_image_url: null };
const profile = '/organization/' + org.slug;
const profileRead = '/api/v1/organizations/public/' + org.slug + '/';

test.use({ viewport: {width: 390, height: 930}, timezoneId: 'UTC', reducedMotion: 'reduce' });

async function fixture(page, baseURL, profileResponse) {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Vite public fixtures require loopback.');
  const writes = [], reads = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/api/**', route => {
    const { pathname, search } = new URL(route.request().url());
    const method = route.request().method();
    if (method !== 'GET') {
      writes.push([method, pathname]);
      return json(route, {}, 405);
    }
    if (pathname === profileRead) {
      reads.push([method, pathname, search]);
      const response = profileResponse(reads.length);
      return json(route, response.body, response.status);
    }
    if (pathname.endsWith('/users/legal/documents/')) return json(route, {}, 503);
    return json(route, {}, 401);
  });
  await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));
  return {writes, reads};
}

test('Vite public pricing keeps the real options and named keyboard navigation', async ({page, baseURL}) => {
  const {writes, reads} = await fixture(page, baseURL, () => { throw new Error('Unexpected organisation read'); });
  await page.goto('/pricing');
  await expect(page.getByRole('heading', {name:'Clear, transparent pricing', exact: true})).toBeVisible();
  await expect(page.getByRole('heading', {name:'Pay As You Go', exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name:'Contact Us', exact: true})).toHaveAttribute('href', '/pricing/organization');
  await expect(page).toHaveTitle('Pricing | ChemistTasker');
  const menu = page.getByRole('button', {name:'Open navigation menu', exact:true});
  if (process.env.CT_VITE_PUBLIC_DETAILS_BASELINE === '1') {
    await expect(menu).toHaveCount(0);
    return;
  }
  await menu.focus();
  await expect(menu).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#vite-pricing-nav-button')).toHaveAttribute('aria-expanded','true');
  const home = page.getByRole('menu', {name:'Open navigation menu', exact:true}).getByRole('menuitem', {name:'Home', exact:true});
  await expect(home).toHaveAttribute('href','/');
  await home.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(baseURL+'/');
  await expect(page.getByRole('heading', { name: 'One Platform. Every Pharmacy Solution', exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  expect(reads).toEqual([]);
});

test('Vite public organisation keeps the exact slug through temporary read and keyboard retry', async ({page, baseURL}) => {
  const {writes, reads} = await fixture(page, baseURL, call => call === 1 ? {status:503, body:{detail:'Synthetic upstream diagnostic'}} : {status:200, body:org});
  await page.goto(profile);
  if (process.env.CT_VITE_PUBLIC_DETAILS_BASELINE === '1') {
    await expect(page).toHaveTitle('Organization Not Found | ChemistTasker');
    expect(reads).toEqual([['GET',profileRead,'']]);
    return;
  }
  await expect(page.getByRole('alert').filter({hasText:'We couldn’t load this organisation profile.'})).toBeVisible();
  await expect(page.getByText('Synthetic upstream diagnostic')).toHaveCount(0);
  await expect(page.getByRole('link', {name:'Browse public shifts', exact:true})).toHaveAttribute('href','/shifts/public-board');
  await expect(page.getByText(org.name, {exact:true})).toHaveCount(0);
  const retry = page.getByRole('button', {name:'Try again', exact:true});
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name:org.name, exact:true})).toBeVisible();
  await expect(page.getByText(org.about, {exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'View Public Job Board', exact:true})).toBeVisible();
  await expect(page.getByRole('link', {name:'Join ChemistTasker', exact:true})).toHaveAttribute('href','/register');
  await expect(page).toHaveTitle(org.name+' | ChemistTasker');
  await expect(page).toHaveURL(baseURL+profile);
  expect(reads).toEqual([['GET',profileRead,''],['GET',profileRead,'']]);
  expect(writes).toEqual([]);
});

test('Vite share QR is readable at compact width and invalid links still give a way home', async ({page, baseURL}, testInfo) => {
  await page.setViewportSize({width:320,height:900});
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '140%'; }));
  const {writes, reads} = await fixture(page, baseURL, () => { throw new Error('Unexpected organisation read'); });
  await page.goto('/share/qr?kind=organization&slug='+org.slug);
  await expect(page.getByRole('heading',{name:'Share a ChemistTasker code', exact:true})).toBeVisible();
  const label = 'Public organisation profile';
  const qr = page.getByLabel('QR code for '+label, {exact:true});
  await expect(qr.locator('svg')).toBeVisible();
  await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:baseURL+profile,exact:true})).toHaveAttribute('href',baseURL+profile);
  const image = await qr.locator('svg').boundingBox();
  expect(image).not.toBeNull();
  if (process.env.CT_VITE_PUBLIC_DETAILS_CAPTURE === '1') {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:testInfo.outputPath('qr-compact.png'), animations:'disabled'});
  }
  if (process.env.CT_VITE_PUBLIC_DETAILS_BASELINE === '1') {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeGreaterThan(320);
    return;
  }
  expect(image.x).toBeGreaterThanOrEqual(0);
  expect(image.x + image.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goto('/share/qr?kind=organization&slug=bad');
  await expect(page.getByRole('alert')).toContainText('This code is invalid');
  await expect(page.locator('main svg')).toHaveCount(0);
  const home = page.getByRole('link', {name:'ChemistTasker home', exact:true});
  await home.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(baseURL+'/');
  expect(writes).toEqual([]);
  expect(reads).toEqual([]);
});

test('Vite public organisation preserves existing not-found behaviour for definite missing profiles', async ({page, baseURL}) => {
  const {writes, reads} = await fixture(page, baseURL, () => ({status:404, body:{detail:'Synthetic missing profile'}}));
  await page.goto(profile);
  await expect(page).toHaveTitle('Organization Not Found | ChemistTasker');
  await expect(page.getByRole('button', {name:'Try again', exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading', {name:org.name, exact:true})).toHaveCount(0);
  expect(reads).toEqual([['GET',profileRead,'']]);
  expect(writes).toEqual([]);
});
