import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

test('marketplace gate offers mobile verification and keeps the eight steps in view', () => {
  const steps = read('features/marketplace/access-steps.tsx');
  const css = read('features/marketplace/add-item-wizard.module.css');
  assert.match(steps, /row\.code==='MOBILE_UNVERIFIED'.*href="\/mobile-verify"/);
  assert.match(read('app/(public)/mobile-verify/page.tsx'), /page="MobileOTPVerify"/);
  assert.match(steps, /IDENTITY_UNVERIFIED/);
  assert.match(steps, /onboardingHref\(role/);
  const stepper = css.match(/\.stepper\s*\{([^}]+)\}/)[1];
  assert.match(stepper, /flex-wrap:\s*wrap/);
  assert.doesNotMatch(stepper, /overflow-x:\s*auto/);
});

test('ethical routes have distinct titles and retain private indexing rules', () => {
  const pages = ['', 'access/', 'inventory/', 'listings/', 'listings/new/', 'transfers/'];
  const titles = pages.map(path => {
    const page = read(`app/(ethical)/marketplace/ethical/${path}page.tsx`);
    assert.doesNotMatch(page, /^['"]use client['"]/);
    const title = page.match(/metadata[^=]*=\s*\{\s*title:\s*'([^']+)'/);
    assert.ok(title, `Missing title for ${path || 'overview'}`);
    return title[1];
  });
  assert.equal(new Set(titles).size, pages.length);
  const layout = read('app/(ethical)/marketplace/ethical/layout.tsx');
  assert.match(layout, /robots:\{index:false,follow:false,nocache:true\}/);
});

const landing = read('app/landing-page.tsx');
const header = read('public/header.tsx');
const personas = read('app/persona-data.ts');
const routes = read('public/routes.ts');

test('emailed referee decline URLs have a single signed-token route in both web clients', () => {
  const assertRouteChain = sourceFor => {
    // The producer queues identity only; the authorized delivery worker owns
    // the signed link, and both public wrappers use the same request controller.
    const producer = sourceFor('../../backend/onboarding/emails.py');
    assert.match(producer, /transaction\.on_commit\(lambda request_id=str\(invitation\.pk\): async_task\(/);
    assert.match(producer, /'onboarding\.tasks\.deliver_referee_message', request_id/);
    const delivery = sourceFor('../../backend/onboarding/referee_delivery.py');
    assert.match(delivery, /token = request_token\(row\)/);
    assert.match(delivery, /'reject_url': f'\{origin\}\/onboarding\/referee-reject\/\{token\}'/);
    assert.match(sourceFor('../src/main.tsx'), /path: 'onboarding\/referee-reject\/:token', element: <RefereeRejectPage \/>/);
    assert.match(sourceFor('app/(public)/onboarding/referee-reject/[token]/page.tsx'), /page="onboarding\/RefereeRejectPage"/);
    assert.match(sourceFor('public/runtime.tsx'), /"onboarding\/RefereeRejectPage": dynamic\(\(\) => import\("@\/migrated\/pages\/onboarding\/RefereeRejectPage"\)/);
    for (const page of ['../src/pages/onboarding/RefereeRejectPage.tsx', 'migrated/pages/onboarding/RefereeRejectPage.tsx']) {
      const source = sourceFor(page);
      const imported = source.match(/import RefereeRequest from '([^']+)';/);
      assert.ok(imported, `${page} must use the common reference controller`);
      assert.equal(resolve(dirname(resolve(process.cwd(), page)), `${imported[1]}.tsx`),
        resolve(process.cwd(), 'shared/referees/RefereeRequest.tsx'));
      if (page.startsWith('migrated/')) {
        assert.match(source, /<RefereeRequest token=\{decodeRefereeRouteToken\(token\)\} mode="decline" baseUrl=\{API_BASE_URL\}/);
      } else {
        assert.match(source, /<RefereeRequest token=\{token\} mode="decline" baseUrl=\{API_BASE_URL\}/);
      }
      assert.doesNotMatch(source, /refIndex/);
    }
    assert.match(sourceFor('shared/referees/RefereeRequest.tsx'), /browserRejectReferee\(transport\(id\), token\)/);
  };
  assertRouteChain(read);

  // A moved owner must not make this guard accept a broken link or a wrapper
  // that drops the signed token. Mutate only in-memory source fixtures.
  for (const [path, before, after] of [
    ['../../backend/onboarding/referee_delivery.py', '/onboarding/referee-reject/{token}', '/onboarding/referee-reject/{token}/1'],
    ['../src/main.tsx', 'onboarding/referee-reject/:token', 'onboarding/referee-reject/:token/:refIndex'],
    ['migrated/pages/onboarding/RefereeRejectPage.tsx', 'token={decodeRefereeRouteToken(token)}', 'token={undefined}'],
    ['migrated/pages/onboarding/RefereeRejectPage.tsx', 'token={decodeRefereeRouteToken(token)}', 'token={token}'],
    ['shared/referees/RefereeRequest.tsx', 'browserRejectReferee(transport(id), token)', "browserRejectReferee(transport(id), 'other-token')"],
  ]) {
    const original = read(path);
    assert.ok(original.includes(before), `Missing negative-control input in ${path}`);
    assert.throws(() => assertRouteChain(file => file === path ? original.replace(before, after) : read(file)),
      assert.AssertionError, `A broken reference route must fail: ${path}`);
  }
});

const routeContract = {
  home: '/',
  register: '/register',
  dashboard: '/dashboard',
  marketplace: '/marketplace',
  marketplaceNew: '/marketplace/new',
  publicShifts: '/shifts/public-board',
  publicTalent: '/talent/public-board',
  hubs: '/hubs',
  news: '/news',
  pricing: '/pricing',
  learning: '/learning',
  blog: '/blog',
  calculator: '/calculator',
  organizationPricing: '/pricing/organization',
  contact: '/contact',
  privacy: '/privacy-policy',
  terms: '/terms-of-service',
};

test('canonical public route registry keeps production destinations', () => {
  for (const [key, route] of Object.entries(routeContract)) {
    assert.match(routes, new RegExp(`${key}: '${route.replaceAll('/', '\\/')}'`));
  }
});

test('public header and landing use the canonical route registry and account wiring', () => {
  for (const key of [
    'marketplace',
    'marketplaceNew',
    'publicShifts',
    'publicTalent',
    'hubs',
    'news',
    'pricing',
    'learning',
    'blog',
    'calculator',
    'organizationPricing',
    'contact',
  ]) {
    assert.match(header, new RegExp(`publicRoutes\\.${key}`));
  }

  for (const key of [
    'register',
    'dashboard',
    'publicShifts',
    'publicTalent',
    'calculator',
    'hubs',
    'pricing',
    'organizationPricing',
    'privacy',
    'terms',
  ]) {
    assert.match(landing, new RegExp(`publicRoutes\\.${key}`));
  }

  assert.match(landing, /const startPath=user\?publicRoutes\.dashboard:publicRoutes\.register;/);
  assert.match(landing, /<AccountControls\/>/);
  assert.match(header, /<AccountControls\s*\/>/);
});

test('public landing keeps Australian app-store destinations and one app promo', () => {
  assert.match(routes, /googlePlay: 'https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.chemisttasker\.app'/);
  assert.match(routes, /appStore: 'https:\/\/apps\.apple\.com\/au\/app\/chemisttasker\/id6759088580'/);
  assert.match(landing, /mobileAppLinks\.googlePlay/);
  assert.match(landing, /mobileAppLinks\.appStore/);

  const appPromoCount = (landing.match(/Take ChemistTasker with you/g) || []).length;
  assert.equal(appPromoCount, 1);
});

test('public landing keeps the current nine-persona model', () => {
  const labels = [...personas.matchAll(/\blabel:\s*'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(labels, [
    'Pharmacy Owner',
    'Pharmacy Manager',
    'Pharmacist',
    'Locum Pharmacist',
    'Pharmacy Assistant',
    'Dispensary Technician',
    'Intern Pharmacist',
    'Pharmacy Student',
    'Junior Pharmacy Staff',
  ]);
});

test('public landing does not inherit unapproved comparison-copy claims', () => {
  for (const unsupported of [
    'Award-compliant',
    'built for the Pharmacy Industry Award',
    'HTTPS, JWT',
    '0 min',
    '+15 min',
    '+30 min',
    '+45 min',
    '+60 min',
  ]) {
    assert.equal(landing.toLowerCase().includes(unsupported.toLowerCase()), false, unsupported);
  }
});


test('public shift search and advanced filters update the server query contract', () => {
  const board = read('migrated/pages/dashboard/sidebar/ShiftsBoard/index.tsx');
  const page = read('migrated/pages/PublicJobBoardPage.tsx');
  assert.match(board, /const updateFilterConfig = /);
  assert.match(board, /onFiltersChange\?\.\(next\);/);
  assert.match(board, /setFilterConfig=\{updateFilterConfig\}/);
  assert.match(board, /onChange=\{\(event\) => updateFilterConfig\(/);
  assert.match(page, /const handleFiltersChange = \(nextFilters: FilterConfig\) => \{\s*setPage\(1\);\s*setFilters\(nextFilters\);/);
  assert.match(page, /loadShifts\(debouncedFilters, page\)/);
});

test('public shift cards group qualifications instead of repeating Required on every skill', () => {
  const cards = read('migrated/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx');
  const requirements = read('../shared/ShiftRequirements.tsx');
  assert.match(cards, /from '@chemisttasker\/shared-ui\/ShiftRequirements'/);
  assert.match(cards, /<ShiftRequirementSummary mustHave=\{shift\.mustHave\} niceToHave=\{shift\.niceToHave\}/);
  assert.match(cards, /<ShiftRequirementDetails mustHave=\{shift\.mustHave\} niceToHave=\{shift\.niceToHave\}/);
  assert.match(requirements, /shiftRequirementGroups\(reg, mustHave, niceToHave\)/);
  assert.match(requirements, /row\('Required'/);
  assert.match(requirements, /row\('Preferred'/);
  assert.match(requirements, /row\('Software'/);
  assert.match(cards, /!publicPresentation && \(shift\.mustHave \|\| \[\]\)\.map/);
  assert.match(cards, /\{!publicPresentation && <Button\s+onClick=\{\(\) => toggleExpandedCard\(shift\.id\)\}/);
});


test('public shift filters occupy natural page height without a nested desktop scrollbar', () => {
  const board = read('migrated/pages/dashboard/sidebar/ShiftsBoard/index.tsx');
  const page = read('migrated/pages/PublicJobBoardPage.tsx');
  assert.match(board, /!isMobile && !hideFiltersAndSort && !hasInvalidPublicScope && \(/);
  assert.match(board, /component="aside"/);
  assert.match(board, /maxHeight: 'none'/);
  assert.match(board, /overflow: 'visible'/);
  assert.doesNotMatch(board, /calc\(100dvh - 124px\)/);
  assert.doesNotMatch(page, /borderRadius: 3, overflow: 'hidden'/);
});

test('filter controls use legible icons, real toggle states and responsive time labels', () => {
  const filters = read('shared-ui/shifts/FiltersSidebar.tsx');
  const parts = read('shared-ui/filterParts.tsx');
  assert.match(parts, /aria-pressed=\{selected\}/);
  assert.match(parts, /flexWrap: 'wrap'/);
  assert.match(parts, /onClick=\{\(\) => setIsOpen\(\(open\) => !open\)\}/);
  assert.match(filters, /CommuteOutlined as CommuteIcon/);
  assert.match(filters, /AccessTimeOutlined as AccessTimeIcon/);
  assert.match(filters, /EventRepeat as EventRepeatIcon/);
  assert.match(filters, /label: 'Morning'/);
  assert.match(filters, /min=\{0\}/);
  assert.match(filters, /aria-label="Minimum hourly rate"/);
  assert.doesNotMatch(filters, /checkedIcon=\{<BoltIcon/);
  assert.doesNotMatch(filters, /type="range"/);
});

test('job-card chip outlines do not clip the labels or icons', () => {
  const cards = read('migrated/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx');
  assert.match(cards, /'& \.MuiChip-root': \{ maxWidth: '100%', minHeight: 28, height: 'auto'/);
  assert.match(cards, /whiteSpace: 'normal', overflow: 'visible'/);
  assert.match(cards, /overflowWrap: 'anywhere'/);
  assert.match(cards, /CommuteOutlined as CommuteIcon/);
});


test('public talent filters use the same natural-height collapsible sidebar pattern as the shift board', () => {
  const board = read('migrated/pages/dashboard/sidebar/TalentBoard/index.tsx');
  const filters = read('migrated/pages/dashboard/sidebar/TalentBoard/components/FiltersSidebar.tsx');
  assert.match(board, /component="aside"/);
  assert.match(board, /aria-label="Talent filters"/);
  assert.match(board, /maxHeight: "none"/);
  assert.match(board, /overflow: "visible"/);
  assert.doesNotMatch(board, /calc\(100dvh - 124px\)/);
  // The public site wraps the shared talent filters and adds its skill icons.
  assert.match(filters, /shared-ui\/talent\/FiltersSidebar/);
  assert.match(filters, /renderSkillIcon=/);
  const shared = read('shared-ui/talent/FiltersSidebar.tsx');
  const parts = read('shared-ui/filterParts.tsx');
  assert.match(parts, /const \[isOpen, setIsOpen\] = useState\(true\)/);
  assert.match(parts, /onClick=\{\(\) => setIsOpen\(\(open\) => !open\)\}/);
  assert.match(shared, /CommuteOutlined as CommuteIcon/);
  assert.match(shared, /SchoolOutlined as SchoolIcon/);
  assert.match(shared, /Students & interns seeking placements/);
});
