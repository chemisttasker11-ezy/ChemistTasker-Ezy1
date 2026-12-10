import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const ref = '294906de-b072-429e-af08-c8f2842a315f';
const shiftId = 51;
const ownerPath = `/dashboard/owner/shifts/${shiftId}`;
const adminPath = `/dashboard/admin/101/shifts/${shiftId}`;
const exactStatusPath = `/api/v1/billing/charge-fulfillment/${shiftId}/checkouts/${ref}/status/`;
const confirmedMessage = 'Booking confirmed for the selected dates.';

const pharmacy = { id: 101, name: 'Fixture Pharmacy', timezone: 'Australia/Brisbane' };
const otherPharmacy = { id: 102, name: 'Second Fixture Pharmacy', timezone: 'Australia/Brisbane' };
async function fixtures(page, user, onStatus, { sites = [pharmacy], activeDetails = true } = {}) {
    const billing = [];
    await installApiFixture(page, user, (route, { path, method }) => {
        if (path.includes('/billing/charge-fulfillment/')) {
            billing.push({ path, method, body: route.request().postData() });
            if (path === exactStatusPath && method === 'GET') return onStatus(route, billing.length);
            return json(route, { detail: 'Unexpected billing request' }, 500);
        }
        if (method === 'GET' && path.endsWith(`/shifts/active/${shiftId}/`)) {
            if (!activeDetails) return json(route, { detail: 'No longer active.' }, 404);
            return json(route, {
                id: shiftId, pharmacy: pharmacy.id, pharmacy_detail: pharmacy,
                role_needed: 'PHARMACIST', employment_type: 'LOCUM', visibility: 'PLATFORM',
                allowed_escalation_levels: ['PLATFORM'], single_user_only: true, slots: [], payment_options: [],
            });
        }
        if (path.endsWith('/pharmacies/')) return json(route, sites);
        if (path.endsWith('/shifts/confirmed/')) return json(route, []);
    });
    // No provider browser calls in the synthetic acceptance.
    await page.route(url => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost', route => route.abort());
    return billing;
}

const exactRead = { path: exactStatusPath, method: 'GET', body: null };

test('owner verifies one exact recorded outcome, then opens confirmed shifts without replaying a payment', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const billing = await fixtures(page, roleUsers.owner, async (route, requestNumber) => {
        if (requestNumber === 1) return json(route, { detail: 'Temporary check outage.' }, 503);
        await held;
        return json(route, { status: 'booked', message: confirmedMessage });
    }, { activeDetails: false });
    const check = page.getByRole('button', { name: 'Check booking status', exact: true });
    const view = page.getByRole('link', { name: 'View confirmed shifts' });
    await page.goto(`${ownerPath}?payment=success&checkout_id=${ref}&shift_id=88&shift_id=99`);
    await expect(page.getByText('We couldn’t check this booking. Check its status before paying again.')).toBeVisible();
    await expect(page.getByText(confirmedMessage)).toHaveCount(0);
    await expect(view).toHaveCount(0);
    await check.focus();
    try {
        await page.keyboard.press('Enter');
        await expect(check).toHaveAttribute('aria-disabled', 'true');
        await expect(page.getByText('Checking recorded booking status…')).toBeVisible();
        await page.keyboard.press('Enter');
        await expect.poll(() => billing).toEqual([exactRead, exactRead]);
        await expect(page.getByText(confirmedMessage)).toHaveCount(0);
    } finally { release(); }
    await expect(page.getByText(confirmedMessage)).toBeVisible();
    await expect(view).toHaveAttribute('href', /^\/dashboard\/owner\/shift-center\/confirmed(?:\?|$)/);
    await view.click();
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/shift-center/confirmed' && !url.searchParams.has('checkout_id'));
    await expect(page.getByRole('tab', { name: 'Confirmed' })).toHaveAttribute('aria-selected', 'true');
    expect(billing).toEqual([exactRead, exactRead]);
});

test('delegated admin with unavailable payment details can review shifts only in the same pharmacy', async ({ page }) => {
    const billing = await fixtures(page, roleUsers.admin, route => json(route, { detail: 'Private checkout details' }, 403));
    await page.goto(`${adminPath}?payment=cancel&checkout_id=${ref}`);
    await expect(page.getByText('This checkout can’t be verified here. Review your confirmed shifts before paying again.')).toBeVisible();
    await expect(page.getByText('Private checkout details')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Check booking status' })).toHaveCount(0);
    const view = page.getByRole('link', { name: 'View confirmed shifts' });
    await expect(view).toHaveAttribute('href', /^\/dashboard\/admin\/101\/shift-center\/confirmed(?:\?|$)/);
    await view.click();
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/admin/101/shift-center/confirmed' && !url.searchParams.has('checkout_id'));
    await expect(page.getByRole('tab', { name: 'Confirmed' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Shifts show here once a worker is booked and confirmed.')).toBeVisible();
    expect(billing).toEqual([exactRead]);
});

for (const query of ['payment=success', 'payment=success&checkout_id=not-a-reference', `payment=success&checkout_id=${ref}&checkout_id=${ref}`]) {
    test(`an unavailable checkout opens a relevant destination without a guess: ${query.slice(0, 51)}`, async ({ page }) => {
        const billing = await fixtures(page, roleUsers.organization, route => json(route, { status: 'booked', message: confirmedMessage }));
        await page.goto(`/dashboard/organization/shifts/${shiftId}?${query}`);
        await expect(page.getByRole('link', { name: 'View confirmed shifts' }))
            .toHaveAttribute('href', /^\/dashboard\/organization\/shift-center\/confirmed(?:\?|$)/);
        await expect(page.getByRole('button', { name: 'Check booking status' })).toHaveCount(0);
        await expect(page.getByText(confirmedMessage)).toHaveCount(0);
        expect(billing).toEqual([]);
    });
}

test('switching pharmacies while the original read is held discards that result without a replacement read', async ({ page }) => {
    const owner = { ...roleUsers.owner,
        memberships: [...roleUsers.owner.memberships, { ...roleUsers.owner.memberships[0],
            id: 1015, pharmacy_id: 102, pharmacy_name: otherPharmacy.name }],
        pharmacies: [pharmacy, otherPharmacy],
    };
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const billing = await fixtures(page, owner, async route => {
        await held;
        return json(route, { status: 'booked', message: confirmedMessage });
    }, { sites: owner.pharmacies });
    const settled = page.waitForResponse(response => new URL(response.url()).pathname === exactStatusPath);
    try {
        await page.goto(`${ownerPath}?payment=success&checkout_id=${ref}&workspace=internal&pharmacy_id=101`);
        await expect.poll(() => billing).toEqual([exactRead]);
        await page.getByRole('button', { name: /Select pharmacy workspace/ }).click();
        await page.getByRole('menuitem', { name: /Second Fixture Pharmacy/ }).click();
        await expect(page).toHaveURL(url => url.searchParams.get('pharmacy_id') === '102');
        await expect(page.getByRole('link', { name: 'View confirmed shifts' }))
            .toHaveAttribute('href', '/dashboard/owner/shift-center/confirmed?workspace=internal&pharmacy_id=102');
    } finally { release(); }
    await settled;
    await expect(page.getByText(confirmedMessage)).toHaveCount(0);
    expect(billing).toEqual([exactRead]);
});

test('an ambiguous fallback shift selection never reads a checkout for the first guessed shift', async ({ page }) => {
    const billing = await fixtures(page, roleUsers.owner, route => json(route, { status: 'booked', message: confirmedMessage }));
    await page.goto(`/dashboard/owner/shift-center/active?payment=success&checkout_id=${ref}&shift_id=51&shift_id=88`);
    await expect(page.getByRole('link', { name: 'View confirmed shifts' })).toBeVisible();
    await expect(page.getByText(confirmedMessage)).toHaveCount(0);
    expect(billing).toEqual([]);
});
