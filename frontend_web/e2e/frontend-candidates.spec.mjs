import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

for (const dated of [false, true]) {
  test(`internal candidates load for ${dated ? 'dated' : 'slotless'} vacancies`, async ({ page }) => {
    const memberRequests = [];
    await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
      if (path.endsWith('/shifts/active/')) return json(route, [{
        id: 51, pharmacy_detail: { id: 101, name: 'Internal Pharmacy' },
        visibility: 'FULL_PART_TIME', allowed_escalation_levels: ['FULL_PART_TIME'],
        role_needed: 'PHARMACIST', employment_type: 'FULL_TIME', single_user_only: true,
        slots: dated ? [{ id: 61, date: '2026-10-31', start_time: '09:00:00', end_time: '17:00:00' }] : [],
      }]);
      if (path.endsWith('/shifts/51/member_status/')) {
        memberRequests.push(url.searchParams.get('slot_id'));
        return json(route, [{ user_id: 81, name: 'Internal Candidate', role: 'PHARMACIST',
          employment_type: 'FULL_TIME', status: 'interested', is_member: true,
          user_detail: { id: 81, first_name: 'Internal', last_name: 'Candidate', role_label: 'Pharmacist' } }]);
      }
      if (path.includes('/counter-offers')) return json(route, []);
    });
    await page.goto('/dashboard/owner/shift-center/active?workspace=internal&pharmacy_id=101');
    await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
    await expect(page.getByText('Internal Candidate', { exact: true }).first()).toBeVisible();
    expect(memberRequests).toContain(dated ? '61' : null);
    await page.getByRole('button', { name: 'Review', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

test('accepting one counteroffer date keeps its remaining date available for review', async ({ page }) => {
  let accepted = false;
  let ratingsReads = 0;
  const profile = { id: 81, first_name: 'Review', last_name: 'Candidate', role_label: 'Pharmacist' };
  const slots = [61, 62].map((id, index) => ({ id, date: `2026-10-${30 + index}`,
    start_time: '09:00:00', end_time: '17:00:00' }));
  const offer = () => ({ id: 91, shift: 51, user: 81, status: 'PENDING', user_detail: profile,
    slots: (accepted ? slots.slice(1) : slots).map(slot => ({ id: slot.id + 100, slot_id: slot.id,
      slot_date: slot.date, proposed_start_time: slot.start_time, proposed_end_time: slot.end_time,
      proposed_rate: '70.00' })) });
  await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith('/ratings/summary/')) {
      ratingsReads += 1;
      if (ratingsReads === 1) return json(route, { detail: 'Synthetic ratings service unavailable' }, 503);
      return json(route, { average: 0, count: 0 });
    }
    if (path.endsWith('/shifts/active/')) return json(route, [{ id: 51, pharmacy: 101,
      pharmacy_detail: { id: 101, name: 'Review Pharmacy' }, visibility: 'PLATFORM',
      allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST', employment_type: 'LOCUM',
      single_user_only: false, slots }]);
    if (path.endsWith('/shift-interests/')) return json(route, slots.map(slot => ({
      id: slot.id + 10, shift: 51, slot_id: slot.id, user_id: 81,
      revealed: true, user: 'Review Candidate', user_detail: profile,
    })));
    if (path.endsWith('/shifts/51/counter-offers/91/accept/')) {
      expect(route.request().postDataJSON()).toEqual({ slot_id: 61 });
      accepted = true;
      return json(route, { detail: 'Offer sent for candidate confirmation.', offer_ids: [121] });
    }
    if (path.endsWith('/shifts/counter-offers-batch/')) return json(route, { 51: [offer()] });
    if (path.includes('/counter-offers')) return json(route, [offer()]);
  });
  await page.goto('/dashboard/owner/shift-center/active');
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  await page.getByRole('button', { name: 'Review offer', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Counter offer', exact: true });
  await expect(dialog.getByRole('region', { name: 'Candidate review details' })).toHaveAttribute('tabindex', '0');
  await expect(dialog.getByText(/worker still needs to confirm.*does not book/i)).toBeVisible();
  await expect(dialog.getByText('Ratings could not be loaded.', { exact: true })).toBeVisible();
  await expect(dialog.getByText('No reviews yet.', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Retry ratings', exact: true }).click();
  await expect(dialog.getByText('No reviews yet.', { exact: true })).toBeVisible();
  expect(ratingsReads).toBe(2);
  await dialog.getByRole('button', { name: 'Accept offer', exact: true }).click();
  await expect.poll(() => accepted).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('group', { name: 'Choose a shift date', exact: true }).getByRole('button', { name: /31 Oct/ }).click();
  await expect(page.getByRole('button', { name: 'Review offer', exact: true })).toBeVisible();
  await expect(page.getByText('Review Candidate', { exact: true }).first()).toBeVisible();
});

for (const role of ['Student', 'Pharmacist']) for (const initiallyRevealed of [true, false]) {
  test(`${role} platform interest retains the work profile after ${initiallyRevealed ? 'a reload' : 'reveal'}`, async ({ page }) => {
    const profile = {
      id: 81, first_name: 'Review', last_name: 'Candidate', short_bio: 'Candidate biography',
      role_label: role, suburb: 'Bendigo', state: 'VIC', verified: true,
      gov_id_verified: true, verification: { verified: true, missing: [], badges: [{ code: 'ID', state: 'verified' }], skill_evidence: {}, outstanding: [], grace_until: null, overseas: false, mobile_waived: false, work_rights: 'CITIZEN_OR_RESIDENT', under_18: false }, skills: ['PRESCRIPTION_DISPENSING'], years_experience: 3,
      open_to_travel: true, coverage_radius_km: 80, travel_states: ['VIC'],
    };
    let reveals = 0;
    await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
      if (path.endsWith('/shifts/active/')) return json(route, [{
        id: 51, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Review Pharmacy' },
        visibility: 'PLATFORM', allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST',
        employment_type: 'LOCUM', single_user_only: false,
        slots: [{ id: 61, date: '2026-10-31', start_time: '09:00:00', end_time: '15:00:00' }],
      }]);
      if (path.endsWith('/shift-interests/')) return json(route, [{
        id: 71, shift: 51, slot_id: 61, user_id: 81, revealed: initiallyRevealed,
        user: initiallyRevealed ? 'Review Candidate' : 'Anonymous Interest User',
        short_bio: initiallyRevealed ? profile.short_bio : null,
        user_detail: initiallyRevealed ? profile : null,
      }]);
      if (path.endsWith('/shifts/51/reveal_profile/')) {
        reveals += 1;
        expect(route.request().postDataJSON()).toEqual({ user_id: 81, slot_id: 61 });
        if (role === 'Student' && reveals === 1) return json(route, { detail: 'Reveal temporarily unavailable' }, 500);
        return json(route, profile);
      }
      if (path.includes('/counter-offers')) return json(route, []);
    });
    await page.goto('/dashboard/owner/shift-center/active?workspace=internal&pharmacy_id=101');
    await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
    if (!initiallyRevealed) await expect(page.getByText('Candidate biography', { exact: true })).toHaveCount(0);
    const review = page.getByRole('button', { name: initiallyRevealed ? 'Review' : 'Reveal', exact: true });
    await review.click();
    if (role === 'Student' && !initiallyRevealed) {
      await expect(page.getByText('Failed to reveal candidate.', { exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText('Candidate biography', { exact: true })).toHaveCount(0);
      await review.click();
    }
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(role, { exact: true })).toBeVisible();
    await expect(dialog.getByText('Verified profile', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Photo ID', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Prescription dispensing', { exact: true })).toBeVisible();
    await expect(dialog.getByText('3 years experience', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Bendigo, VIC/)).toBeVisible();
    expect(reveals).toBe(initiallyRevealed ? 0 : role === 'Student' ? 2 : 1);
  });
}

test('a slow earlier candidate review cannot replace the candidate selected afterward', async ({ page }) => {
  let releaseFirst;
  let firstStarted = false;
  let firstFinished = false;
  const pendingFirst = new Promise(resolve => { releaseFirst = resolve; });
  await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/shifts/active/')) return json(route, [{
      id: 51, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Review Pharmacy' },
      visibility: 'PLATFORM', allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST',
      employment_type: 'LOCUM', single_user_only: false,
      slots: [{ id: 61, date: '2026-10-31', start_time: '09:00:00', end_time: '15:00:00' }],
    }]);
    if (path.endsWith('/shift-interests/')) return json(route, [81, 82].map(id => ({
      id, shift: 51, slot_id: 61, user_id: id, revealed: true,
      user: id === 81 ? 'First Candidate' : 'Second Candidate',
      user_detail: { id, first_name: id === 81 ? 'First' : 'Second', last_name: 'Candidate', role_label: 'Student' },
    })));
    if (path.endsWith('/ratings/summary/')) {
      if (url.searchParams.get('target_id') === '81') { firstStarted = true; await pendingFirst; }
      return json(route, { average: 4, count: 1 });
    }
    if (path.endsWith('/ratings/')) {
      const id = Number(url.searchParams.get('target_id'));
      await json(route, { count: 1, results: [{ id, stars: 4, comment: id === 81 ? 'First review' : 'Second review' }] });
      if (id === 81) firstFinished = true;
      return true;
    }
  });
  await page.goto('/dashboard/owner/shift-center/active');
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  const reviews = page.getByRole('button', { name: 'Review', exact: true });
  await reviews.nth(0).click();
  await expect.poll(() => firstStarted).toBe(true);
  await reviews.nth(1).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Second Candidate', { exact: true })).toBeVisible();
  releaseFirst();
  await expect.poll(() => firstFinished).toBe(true);
  await expect(dialog.getByText('Second review', { exact: true })).toBeVisible();
  await expect(dialog.getByText('First Candidate', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('First review', { exact: true })).toHaveCount(0);
});

for (const initiallyRevealed of [true, false]) {
  test(`counteroffer review keeps the full interest profile after ${initiallyRevealed ? 'reload' : 'a failed reveal and retry'}`, async ({ page }) => {
    const profile = { id: 81, first_name: 'Review', last_name: 'Candidate', role_label: 'Student',
      short_bio: 'Full work biography', verified: true, gov_id_verified: true,
      verification: { verified: true, missing: [], badges: [{ code: 'ID', state: 'verified' }], skill_evidence: {}, outstanding: [], grace_until: null, overseas: false, mobile_waived: false, work_rights: 'CITIZEN_OR_RESIDENT', under_18: false },
      skills: ['PRESCRIPTION_DISPENSING'], years_experience: 3, suburb: 'Bendigo', state: 'VIC' };
    let reveals = 0;
    await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
      if (path.endsWith('/shifts/active/')) return json(route, [{ id: 51, pharmacy: 101,
        pharmacy_detail: { id: 101, name: 'Review Pharmacy' }, visibility: 'PLATFORM',
        allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST', employment_type: 'LOCUM',
        single_user_only: false, slots: [{ id: 61, date: '2026-10-31', start_time: '09:00:00', end_time: '15:00:00' }] }]);
      if (path.endsWith('/shift-interests/')) return json(route, [{ id: 71, shift: 51, slot_id: 61,
        user_id: 81, revealed: initiallyRevealed, user: initiallyRevealed ? 'Review Candidate' : 'Anonymous Interest User',
        user_detail: initiallyRevealed ? profile : null }]);
      const offer = { id: 91, shift: 51, user: 81, status: 'PENDING', user_detail: initiallyRevealed
        ? { id: 81, first_name: 'Review', last_name: 'Candidate', short_bio: 'Basic offer biography' } : null,
        slots: [{ id: 92, slot_id: 61, slot_date: '2026-10-31', proposed_start_time: '09:00:00', proposed_end_time: '15:00:00', proposed_rate: '70.00' }] };
      if (path.endsWith('/shifts/counter-offers-batch/')) return json(route, { 51: [offer] });
      if (path.includes('/counter-offers')) return json(route, [offer]);
      if (path.endsWith('/shifts/51/reveal_profile/')) {
        reveals += 1;
        expect(route.request().postDataJSON()).toEqual({ user_id: 81, slot_id: 61 });
        return reveals === 1 ? json(route, { detail: 'Temporary failure' }, 500) : json(route, profile);
      }
    });
    await page.goto('/dashboard/owner/shift-center/active');
    await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
    const review = page.getByRole('button', { name: initiallyRevealed ? 'Review offer' : 'Reveal offer', exact: true });
    await review.click();
    if (!initiallyRevealed) {
      await expect(page.getByText('Failed to reveal candidate.', { exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await review.click();
    }
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Student', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Prescription dispensing', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Full work biography', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Verified profile', { exact: true })).toBeVisible();
    expect(reveals).toBe(initiallyRevealed ? 0 : 2);
  });
}

for (const [board, workspace, visibility] of [['public', 'platform', 'PLATFORM'], ['community', 'internal', 'LOCUM_CASUAL']]) {
  test(`${board} recurring worker offer uses its exact date and ID through confirmation and decline`, async ({ page }) => {
    const actor = roleUsers.pharmacist;
    const actions = [], details = [];
    const base = { id: 61, date: '2030-01-07', start_time: '09:00:00', end_time: '17:00:00', is_recurring: true,
      recurring_days: [1], recurring_end_date: '2030-02-04', rate: '99.00' };
    const shift = { id: 51, visibility, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Recurring offer pharmacy' },
      role_needed: 'PHARMACIST', employment_type: 'LOCUM', single_user_only: false, slots: [base] };
    const row = (id, date, start, end) => ({
      id, shift: 51, shift_detail: shift, user: actor.id, slot: 61, slot_detail: base, status: 'PENDING',
      offered_slot_date: date, offered_start_time: start, offered_end_time: end, offered_rate: '87.65',
    });
    const pending = [
      row(91, '2030-01-14', '09:00:00', '17:00:00'), row(92, '2030-01-21', '20:00:00', '06:00:00'),
      row(93, '2030-01-28', '09:00:00', '17:00:00'), row(94, null, null, null),
      { id: 95, shift: 52, shift_detail: { ...shift, id: 52, pharmacy_detail: { name: 'Whole vacancy' },
        single_user_only: true, employment_type: 'PART_TIME', slots: [] }, user: actor.id, slot: null, status: 'PENDING' },
    ];
    let drift = false, rateDrift = false;
    await installApiFixture(page, actor, async (route, { path, url, method }) => {
      if (path.endsWith('/shift-offers/')) {
        return json(route, url.searchParams.get('status') === 'PENDING'
          ? pending.filter(offer => !actions.some(action => action.id === offer.id)) : []);
      }
      const match = /\/shift-offers\/(\d+)\/(?:(accept|decline)\/)?$/.exec(path);
      if (!match) return;
      const id = Number(match[1]), offer = pending.find(row => row.id === id);
      if (match[2] && method === 'POST') {
        actions.push({ id, action: match[2], body: match[2] === 'accept' ? route.request().postDataJSON() : null });
        return json(route, { status: 'ACCEPTED' });
      }
      if (method === 'GET' && offer) {
        details.push(id);
        return json(route, { ...offer, ...(id === 91 && drift ? { offered_start_time: '10:00:00' } : {}),
          ...(id === 92 && rateDrift ? { offered_rate: '55.00' } : {}), engagement_terms_preview: {
          blocked: false, acceptance_required: id === 91, terms_version: `v${id}`, engagement_kind: 'SHIFT_EMPLOYMENT',
          occurrences: [{ slot_id: 61, date: offer.offered_slot_date, start_time: offer.offered_start_time, end_time: offer.offered_end_time }],
        } });
      }
    });

    await page.goto(`/dashboard/pharmacist/shifts/${board}?workspace=${workspace}`);
    const boardTab = page.getByRole('tab', { name: board === 'public' ? 'Public' : 'Community', exact: true });
    await expect(boardTab).toBeVisible();
    if (await boardTab.getAttribute('aria-selected') !== 'true') await boardTab.click();
    await expect(boardTab).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Offers', exact: true }).click();
    const offers = page.getByRole('region', { name: 'Offers for specific dates', exact: true });
    await expect(offers.getByText(/14 Jan 2030.*09:00 to 17:00/)).toBeVisible();
    await expect(offers.getByText(/21 Jan 2030.*20:00 to 06:00 .*next day/)).toBeVisible();
    await expect(offers.getByText(/7 Jan 2030/)).toHaveCount(0);
    const unavailable = offers.getByRole('article').filter({
      has: page.getByRole('heading', { name: 'Date or time unavailable', exact: true }),
    });
    await expect(unavailable).toBeVisible();
    await expect(unavailable.getByRole('status')).toHaveText('Refresh your offers to check this date before responding.');
    await expect(unavailable.getByRole('button', { name: /^(Accept|Decline) offer for / })).toHaveCount(0);
    if (board === 'public') await expect(unavailable.getByRole('button', { name: 'Refresh offers', exact: true })).toBeEnabled();
    await expect(offers.getByRole('button', { name: /^Accept offer for / })).toHaveCount(3);
    await expect(offers.getByText('$87.65 / hour', { exact: true })).toHaveCount(3);
    await expect(offers.getByText(/99[.]00/)).toHaveCount(0);
    await expect(page.getByText('Whole vacancy', { exact: true })).toBeVisible();
    rateDrift = true;
    await offers.getByRole('button', { name: /Accept offer for .*21 Jan 2030/ }).click();
    await expect(page.getByText(
      board === 'public'
        ? /the offer’s date, time or rate changed\. nothing was accepted/i
        : /the offered date, time or rate changed/i,
    ).first()).toBeVisible();
    expect(actions).toHaveLength(0);
    rateDrift = false;
    await offers.getByRole('button', { name: /Accept offer for .*21 Jan 2030/ }).click();
    await expect.poll(() => actions.map(a => [a.id, a.action])).toEqual([[92, 'accept']]);
    expect(actions[0].body.terms_version).toBe('v92');
    await offers.getByRole('button', { name: /Decline offer for .*28 Jan 2030/ }).click();
    const decline = page.getByRole('dialog', { name: 'Decline this offer?' });
    await expect(decline.getByText(/28 Jan 2030/)).toBeVisible();
    expect(actions).toHaveLength(1);
    await decline.getByRole('button', { name: 'Decline offer', exact: true }).click();
    await expect.poll(() => actions.map(a => [a.id, a.action])).toEqual([[92, 'accept'], [93, 'decline']]);
    await offers.getByRole('button', { name: /Accept offer for .*14 Jan 2030/ }).click();
    const terms = page.getByRole('dialog');
    await expect(terms.getByText(/Mon, 14 Jan 2030/)).toBeVisible();
    await terms.getByRole('checkbox', { name: /I have reviewed and accept the shift engagement terms/ }).check();
    drift = true;
    await terms.getByRole('button', { name: 'Accept & confirm shift', exact: true }).click();
    await expect(page.getByText(
      board === 'public'
        ? /the offer’s date, time or rate changed\. nothing was accepted/i
        : /the offered date, time or rate changed/i,
    ).first()).toBeVisible();
    expect(details.filter(id => id === 91)).toHaveLength(2);
    expect(actions.map(a => a.id)).toEqual([92, 93]);

    drift = false;
    await offers.getByRole('button', { name: /Accept offer for .*14 Jan 2030/ }).click();
    await expect(terms.getByText(/Mon, 14 Jan 2030/)).toBeVisible();
    await terms.getByRole('checkbox', { name: /I have reviewed and accept the shift engagement terms/ }).check();
    await terms.getByRole('button', { name: 'Accept & confirm shift', exact: true }).click();
    await expect.poll(() => actions.map(a => [a.id, a.action])).toEqual([[92, 'accept'], [93, 'decline'], [91, 'accept']]);
    expect(actions[2].body.terms_version).toBe('v91');
    await page.getByRole('tab', { name: 'Browse', exact: true }).click();
    await expect(offers).toHaveCount(0);
    expect(actions.map(a => a.id)).toEqual([92, 93, 91]);
  });
}
