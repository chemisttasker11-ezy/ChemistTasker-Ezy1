import { expect, test } from '@playwright/test';

const origin = process.env.CT_PUBLIC_ORGANISATION_ORIGIN;
const axeScript = process.env.CT_PUBLIC_ORGANISATION_AXE;
const slug = 'harbourview-pharmacy-group';
const route = `/organization/${slug}`;
const profile = {
  id: 17,
  slug,
  name: 'Harbourview Community Pharmacy Group',
  about: 'An independent pharmacy group supporting neighbourhoods across South East Queensland.',
  cover_image_url: null,
};

test.skip(process.env.CT_RUN_PUBLIC_ORGANISATION_RECOVERY !== '1', 'Requires the exact local Next production build and synthetic organisation route.');

async function wire(page, responses) {
  const reads = [];
  const boardReads = [];
  await page.route('**/*', async requestRoute => {
    const request = requestRoute.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return requestRoute.abort();
    if (url.pathname.includes('/organizations/public/')) {
      reads.push({ path: url.pathname, verb: request.method() });
      const reply = responses[Math.min(reads.length - 1, responses.length - 1)];
      return requestRoute.fulfill({ status: reply.status, json: reply.json ?? { detail: 'Raw synthetic server detail' } });
    }
    if (url.pathname.endsWith('/public-job-board/')) {
      boardReads.push({ organization: url.searchParams.get('organization'), verb: request.method() });
      return requestRoute.fulfill({ json: { count: 0, results: [] } });
    }
    if (url.pathname.startsWith('/api/')) return requestRoute.fulfill({ status: 401, json: { detail: 'No active account' } });
    return requestRoute.continue();
  });
  return { reads, boardReads };
}

function surface(page) {
  return page.locator('section[aria-labelledby="organisation-title"]');
}

for (const width of [320, 390, 1440]) {
  test(`organisation outage has truthful accessible recovery at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { reads } = await wire(page, [{status: 503}]);
    await page.goto(origin + route);
    const profileContent = surface(page);
    await expect(profileContent.getByRole('heading', { level: 1 })).toHaveText('We couldn’t load this profile');
    await expect(profileContent.getByText('Raw synthetic server detail')).toHaveCount(0);
    await expect(profileContent.getByRole('link', { name: 'Browse public shifts' })).toHaveAttribute('href', '/shifts/public-board');
    expect(await profileContent.getByRole('button', { name: 'Reload profile' }).evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(reads).toEqual([{ path: `/api/platform/organizations/public/${slug}/`, verb: 'GET' }]);
    expect(axeScript, 'Use the existing axe-core script with this explicit suite').toBeTruthy();
    await page.addScriptTag({path: axeScript});
    const findings = await page.evaluate(() => window.axe.run('section[aria-labelledby="organisation-title"]'));
    expect(findings.violations.map(({id, nodes}) => ({id, nodes: nodes.map(n => n.target)}))).toEqual([]);
  });
}

test('keyboard retry issues one additional same-profile GET and restores the scoped board link', async ({ page }) => {
  const { reads, boardReads } = await wire(page, [{status:503}, {status:200, json:profile}]);
  await page.goto(origin + route);
  const retry = surface(page).getByRole('button', {name:'Reload profile'});
  await retry.focus();
  await retry.press('Enter');
  const heading = surface(page).getByRole('heading', {name:profile.name, level:1});
  await expect(heading).toBeFocused();
  const link = surface(page).getByRole('link', {name:'View this organisation’s shifts'});
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute('href','/shifts/public-board?organization=17');
  await expect(page.getByRole('heading',{name:'About this organisation'})).toBeVisible();
  expect(reads).toEqual(Array(2).fill({path:`/api/platform/organizations/public/${slug}/`,verb:'GET'}));
  await link.click();
  await expect(page).toHaveURL(origin + '/shifts/public-board?organization=17');
  await expect.poll(() => boardReads.some(read => read.organization === '17' && read.verb === 'GET')).toBeTruthy();
});

test('missing profile offers only a direct public board action and never retries itself', async ({ page }) => {
  const { reads } = await wire(page, [{status:404}]);
  await page.goto(origin + route);
  await expect(surface(page).getByRole('heading', { level: 1 })).toHaveText('Organisation profile not found');
  await expect(surface(page).getByRole('button', { name:'Reload profile' })).toHaveCount(0);
  const board = surface(page).getByRole('link', {name:'Browse public shifts'});
  await expect(board).toHaveAttribute('href', '/shifts/public-board');
  await board.click();
  await expect(page).toHaveURL(origin + '/shifts/public-board');
  expect(reads).toHaveLength(1);
});

test('denied profile does not infer a missing organisation or offer a futile retry', async ({ page }) => {
  const { reads } = await wire(page, [{status:403}]);
  await page.goto(origin + route);
  await expect(surface(page).getByRole('heading', {level:1})).toHaveText('This profile isn’t available');
  await expect(surface(page).getByRole('button')).toHaveCount(0);
  await expect(surface(page).getByRole('link', {name:'Browse public shifts'})).toBeVisible();
  expect(reads).toHaveLength(1);
});

test('an invalid success body cannot generate a scoped application destination', async ({ page }) => {
  await wire(page, [{status:200, json:{...profile, id:0, name:'Synthetic corrupt profile'}}]);
  await page.goto(origin + route);
  await expect(surface(page).getByRole('heading', {level:1})).toHaveText('We couldn’t load this profile');
  await expect(surface(page).getByRole('link', {name:'View this organisation’s shifts'})).toHaveCount(0);
});

for (const width of [320, 1440]) {
  test(`a missing organisation cover falls back to the no-cover profile at ${width}px`, async ({ page }) => {
    const mediaPath = '/media/fixture-missing-organisation-cover.jpg';
    let failedCovers = 0;
    await page.setViewportSize({width, height:900});
    const {reads, boardReads} = await wire(page, [{status:200, json:{...profile, cover_image_url:origin + mediaPath}}]);
    await page.route(origin + mediaPath, request => {
      failedCovers += 1;
      return request.fulfill({status:404, body:''});
    });
    await page.goto(origin + route);
    const content = surface(page);
    await expect(content.getByRole('heading',{name:profile.name, level:1})).toBeVisible();
    await expect.poll(() => failedCovers).toBe(1);
    await expect(content.locator('img')).toHaveCount(0);
    const action = content.getByRole('link',{name:'View this organisation’s shifts'});
    await action.focus();
    await action.press('Enter');
    await expect(page).toHaveURL(origin + '/shifts/public-board?organization=17');
    await expect.poll(() => boardReads.some(read => read.organization === '17' && read.verb === 'GET')).toBeTruthy();
    expect(reads).toEqual([{path:`/api/platform/organizations/public/${slug}/`,verb:'GET'}]);
    expect(failedCovers).toBe(1);
  });
}

test('a working organisation cover stays visible and decorative', async ({ page }) => {
  const src = origin + '/assets/pharmacist-rahul.jpg';
  await wire(page, [{status:200, json:{...profile, cover_image_url:src}}]);
  await page.goto(origin + route);
  const cover = surface(page).locator('img');
  await expect(cover).toHaveAttribute('src',src);
  await expect(cover).toHaveAttribute('alt','');
  await expect.poll(() => cover.evaluate(image => image.complete && image.naturalWidth > 0)).toBeTruthy();
});
