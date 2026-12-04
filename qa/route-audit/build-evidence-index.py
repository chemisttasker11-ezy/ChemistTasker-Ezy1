"""Build a conservative exact-key evidence index. A link is not a route-wide pass."""
import csv
import io
import json
import pathlib
import subprocess
import sys
from collections import Counter, defaultdict

root = pathlib.Path('ct-phase4-polish-20261203')
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path('phase4-readiness/evidence/route-count-audit-20261204')
out.mkdir(parents=True, exist_ok=True)
archive = 'd2c53eb99858a900ce482b0a91a3260a4a37a5cd'
base_path = 'acceptance-wave-02/PHASE4_SCREEN_AND_STATE_COVERAGE.csv'
def read_csv(path):
    cmd = ['git', '-C', str(root), 'show', f'{archive}:{path}']
    return list(csv.DictReader(io.StringIO(subprocess.check_output(cmd, text=True))))

base = read_csv(base_path)
keys = {(x['platform'], x['route']) for x in base}
assert len(keys) == len(base) == 546
joined = defaultdict(list)
unjoined = []
platforms = {'Web': 'vite', 'Web Vite': 'vite', 'Web Next': 'next', 'Vite Web': 'vite',
             'Next': 'next', 'Expo': 'expo', 'Expo components via RNW': 'expo'}

def add(platform, route, role, state, kind, ref, original='', before='', after=''):
    k = (platform, route)
    if k not in keys:
        unjoined.append((platform, original or route, state, ref))
        return
    joined[k].append(dict(platform=platform, route=route, exact_entry=original or route,
                          role=role, state=state, proof_kind=kind, evidence_ref=ref,
                          before=before, after=after))

for wave in ('08', '09', '26'):
    path = f'PHASE4_WAVE_{wave}_SCREEN_STATE_EVIDENCE.csv' if wave != '26' else 'PHASE4_WAVE26_SCREEN_STATE_EVIDENCE.csv'
    for lineno, x in enumerate(read_csv(path), 2):
        entry = x.get('route_or_entry', x.get('route', ''))
        route = entry.split('?')[0].removesuffix(' (account section)')
        kind = 'RNW synthetic' if x['platform'] in ('Expo', 'Expo components via RNW') else 'Chromium synthetic'
        add(platforms[x['platform']], route, x['role'], x['state'], kind, f'{path}#L{lineno}',
            entry, x.get('before', x.get('baseline_evidence', '')),
            x.get('after', x.get('updated_evidence', '')))

# Each path below was checked against both a report that explicitly states the entry and the census.
# A concrete route or Next file-segment is normalized only where the report supplies it.
curated = [
    ('vite', '/dashboard/owner/overview', 'owner-selected site', 'populated and retry', 'Chromium synthetic', 'visual/wave-11/owner/OWNER_OVERVIEW_EVIDENCE.md'),
    ('next', '/shifts/public-board', 'anonymous', 'loaded and empty/retry', 'Chromium synthetic', 'visual/wave-11/public/PUBLIC_SHIFT_BOARD.md'),
    ('expo', '/pharmacist/dashboard', 'worker entry', 'related Home cases', 'RNW exact-entry module', 'visual/wave-11/expo/WAVE11_EXPO_WORKER_HOME.md'),
    ('expo', '/otherstaff/dashboard', 'other-staff entry', 'related Home cases', 'RNW exact-entry module', 'visual/wave-11/expo/WAVE11_EXPO_WORKER_HOME.md'),
    ('vite', '/dashboard/admin/:pharmacyId/overview', 'delegated manager', 'permitted vs restricted sections', 'Chromium synthetic', 'visual/wave-12/manager/MANAGER_OVERVIEW_EVIDENCE.md', '/dashboard/admin/155/overview'),
    ('vite', '/dashboard/pharmacist/invoice', 'worker', 'GST worksheet stored-data fixture', 'Chromium synthetic', 'visual/wave-13/finance/WAVE13_GST_WORKSHEET.md'),
    ('next', '/organization/:slug', 'anonymous', 'organisation public fixture', 'Chromium synthetic', 'visual/wave-13/public/WAVE13_PUBLIC_ORGANISATION.md', '/organization/[slug]'),
    ('next', '/marketplace/items/:id/:slug', 'ordinary buyer', 'photo vs none and actions', 'Chromium synthetic', 'visual/wave-19/next/PHASE4_WAVE_19_NEXT_BUYER_DETAIL.md', '/marketplace/items/[id]/[slug]'),
    ('expo', '/my-roster', 'worker', 'same-context recovery', 'RNW synthetic', 'visual/wave-19/expo/MOBILE_WORKER_ROSTER_EVIDENCE.md'),
    ('next', '/shifts/public-board', 'anonymous', 'filter change without redundant read', 'Chromium synthetic', 'PHASE4_WAVE24_FUNCTION_AND_MICRO_POLISH.md'),
    ('next', '/talent/public-board', 'anonymous', 'same-page filter recovery', 'Chromium synthetic', 'PHASE4_WAVE24_FUNCTION_AND_MICRO_POLISH.md'),
    ('vite', '/dashboard/owner/invoice', 'authorised owner', 'current received paid, unpaid, revision control', 'Chromium synthetic', 'visual/wave-27/finance/PHASE4_WAVE27_PAID_INVOICE.md'),
    ('kiosk', '/kiosk.html', 'authorised manager', 'unconfirmed sync, explicit retry, confirmed queue', 'Chromium with synthetic bridge', 'visual/wave-27/kiosk/PHASE4_WAVE27_KIOSK_SYNC_RECOVERY.md'),
    ('expo', '/admin-invitations', 'signed-in worker', 'paired invitation read unavailable at startup or refresh and then recovered', 'RNW synthetic', 'visual/wave-28/expo/PHASE4_WAVE28_EXPO_INVITATION_SCOPE.md'),
    ('expo', '/my-leave', 'signed-in worker with active pharmacy membership', 'single-section failure, known empty, and same-scope retry', 'RNW synthetic', 'visual/wave-29/expo/PHASE4_WAVE29_EXPO_LEAVE_READBACK.md'),
    ('expo', '/my-leave', 'signed-in worker with active pharmacy membership', 'grouped header, status/date and 130% text layout', 'RNW synthetic', 'visual/wave-30/expo/PHASE4_WAVE30_EXPO_LEAVE_VISUAL.md'),
    ('kiosk', '/kiosk.html', 'authorised manager', 'premium queue hierarchy, separate sync feedback and responsive actions', 'Chromium with synthetic bridge', 'visual/wave-30/kiosk/PHASE4_WAVE30_KIOSK_MANAGER_VISUAL.md'),
    ('vite', '/dashboard/admin/:pharmacyId/manage-pharmacies/roster', 'authorised delegated manager', 'populated published Day/Staff modes, scoped Draft and browser keyboard', 'Chromium synthetic', 'visual/wave-31/roster/PHASE4_WAVE31_DELEGATED_ROSTER_VISUAL.md', '/dashboard/admin/155/manage-pharmacies/roster'),
    ('vite', '/dashboard/admin/:pharmacyId/manage-pharmacies/roster', 'authorised delegated manager', 'Staff mode edit eligibility, published vs draft and keyboard clarity', 'Chromium synthetic', 'visual/wave-32/roster/PHASE4_WAVE32_STAFF_ROSTER_AFFORDANCES.md', '/dashboard/admin/155/manage-pharmacies/roster'),
    ('vite', '/dashboard/admin/:pharmacyId/manage-pharmacies/roster', 'authorised delegated manager', 'Coverage Draft/Published/Archived, scoped read failure, expanded dark and focus contrast', 'Chromium synthetic', 'visual/wave-33/coverage/PHASE4_WAVE33_COVERAGE_STATE_AND_GUIDANCE.md', '/dashboard/admin/155/manage-pharmacies/roster'),
    ('vite', '/dashboard/pharmacist/shifts/history', 'signed-in pharmacist, personal Platform workflow', 'past-shifts failure, real empty/loaded and same-scope keyboard retry with independent outcomes', 'Chromium synthetic', 'PHASE4_WAVE34_HISTORY_RECOVERY_AND_FOCUS.md', '/dashboard/pharmacist/shifts/history?workspace=platform'),
    ('vite', '/dashboard/pharmacist/availability', 'signed-in pharmacist, personal availability', 'read error vs true empty, single read-only recovery, held explicit slot preference and safe partial-save reselect', 'Chromium synthetic', 'PHASE4_WAVE35_AVAILABILITY_AND_INVOICES.md'),
    ('expo', '/owner/invoice', 'authorised owner receiving invoices', 'first error vs empty, stale last-loaded facts, no stale actions, current paid recovery, denial/session change', 'RNW synthetic', 'PHASE4_WAVE35_AVAILABILITY_AND_INVOICES.md'),
    ('vite', '/dashboard/pharmacist/availability', 'signed-in pharmacist, personal availability', '42-day mini-calendar, light and dark adjacent dates, native button activation, keyboard focus and pointer drag', 'Chromium synthetic', 'PHASE4_WAVE36_CALENDAR_AND_INVOICE_ACCESSIBILITY.md'),
    ('expo', '/owner/invoice', 'authorised owner receiving invoices', 'scope loading and denial, natural keyboard Reload, retry pending/focus restoration without stealing focus', 'RNW synthetic', 'PHASE4_WAVE36_CALENDAR_AND_INVOICE_ACCESSIBILITY.md'),
    ('vite', '/dashboard/my-hours', 'signed-in pharmacist, exact own-history permalink', 'true absence / 403 vs same-ID read-only link retry and returned drawer focus', 'Chromium synthetic', 'PHASE4_WAVE37_MY_HOURS_AND_NEXT_SHIFTS.md', '/dashboard/my-hours?timesheet=81'),
    ('expo', '/next-shifts', 'signed-in pharmacist', 'cold/true empty, failed current read with unavailable storage, last-loaded controls and current scope recovery', 'RNW synthetic', 'PHASE4_WAVE37_MY_HOURS_AND_NEXT_SHIFTS.md'),
    ('vite', '/dashboard/admin/:pharmacyId/shifts/active', 'delegated internal roster manager', 'private selected slot and audience read outage/denial vs genuine empty, known adjacent counts, exact read-only keyboard retry', 'Chromium synthetic', 'PHASE4_WAVE38_CANDIDATES_AND_NOTIFICATIONS.md', '/dashboard/admin/101/shifts/active?workspace=internal&pharmacy_id=101'),
    ('expo', '/pharmacist/notifications', 'signed-in pharmacist', 'passive read alert semantics, real payload-backed action and post-receipt keyboard continuation', 'RNW synthetic', 'PHASE4_WAVE38_CANDIDATES_AND_NOTIFICATIONS.md'),
    ('vite', '/dashboard/admin/:pharmacyId/calendar', 'delegated same-pharmacy roster manager', 'work-note staff read outage vs confirmed empty, existing unassigned note and draft-preserving same-site retry', 'Chromium synthetic', 'PHASE4_WAVE39_CALENDAR_AND_SAVED_CONTACTS.md', '/dashboard/admin/101/calendar?workspace=internal&pharmacy_id=101&date=2026-12-04'),
    ('expo', '/share/saved', 'signed-in saved QR contacts', 'checking, genuine empty, account/device partial reads, read-only retry and paused local-dependent mutations', 'RNW synthetic', 'PHASE4_WAVE39_CALENDAR_AND_SAVED_CONTACTS.md'),
    ('vite', '/dashboard/admin/:pharmacyId/calendar', 'delegated roster manager, two authorized assignments', 'atomic pharmacy switch preserving non-today date, aligned frames and late-scope reads', 'Chromium synthetic', 'PHASE4_WAVE40_DELEGATED_CALENDAR_AND_MANAGER_LEAVE.md', '/dashboard/admin/101/calendar?workspace=internal&pharmacy_id=101&date=2026-12-13'),
    ('expo', '/workforce/leave-requests', 'authorized owner manager, pharmacy 9', 'paired current request and balance flow, incomplete read vs genuine no results, scoped read-only retry', 'RNW synthetic', 'PHASE4_WAVE40_DELEGATED_CALENDAR_AND_MANAGER_LEAVE.md', '/workforce/leave-requests?pharmacy_id=9'),
    ('vite', '/dashboard/owner/calendar', 'owner with two authorized pharmacies', 'validated non-today deep link and pharmacy switch; month/day/Today, note, Back and matched healthy', 'Chromium synthetic', 'PHASE4_WAVE41_OWNER_CALENDAR_AND_SUBSCRIPTION.md', '/dashboard/owner/calendar?workspace=internal&pharmacy_id=101&date=2027-01-13'),
    ('expo', '/owner/subscription-seats', 'confirmed owner scope', 'recognized existing checkout return status one GET, validated scope, clean query and no payment inference', 'RNW synthetic', 'PHASE4_WAVE41_OWNER_CALENDAR_AND_SUBSCRIPTION.md', '/owner/subscription-seats?checkout=seat_success'),
    ('vite', '/dashboard/admin/:pharmacyId/manage-pharmacies/my-pharmacies', 'currently assigned delegated administrator', 'matching site profile retry, terminal unavailable and validated-only team reads', 'Chromium synthetic', 'PHASE4_WAVE42_PHARMACY_OVERVIEW_AND_CLOCK.md', '/dashboard/admin/101/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101'),
    ('expo', '/attendance/clock', 'signed-in pharmacist in fixture', 'unknown clock status vs verified idle/active; same-scope read-only retry and preserved independent location route', 'RNW synthetic', 'PHASE4_WAVE42_PHARMACY_OVERVIEW_AND_CLOCK.md'),
    ('vite', '/dashboard/workforce/settings', 'owner with verified pharmacy scope', 'contracted-hours partial availability, targeted retry, scoped per-row saving and other draft retention', 'Chromium synthetic', 'PHASE4_WAVE43_CONTRACTED_HOURS_AND_PAYMENT_PROFILE.md', '/dashboard/workforce/settings?pharmacy_id=101&workspace=internal'),
    ('expo', '/pharmacist/profile-payment', 'authenticated pharmacist', 'current profile read, honest verified/unverified status, scoped GET retry, keyboard and account guards', 'RNW synthetic', 'PHASE4_WAVE43_CONTRACTED_HOURS_AND_PAYMENT_PROFILE.md'),
    ('vite', '/dashboard/ratings', 'authenticated personal or authorised pharmacy inbox', 'missing server page vs ordinary 503 and scoped navigation recovery', 'Chromium synthetic', 'visual/wave-44/ratings/PHASE4_WAVE44_RATINGS_PAGINATION.md', '/dashboard/ratings', 'visual/wave-44/ratings/screens/baseline-light-390-removed-page-failure.png', 'visual/wave-44/ratings/screens/candidate-light-390-focused.png'),
    ('expo', '/organization/pharmacies', 'authorised organisation user', 'verified pharmacy list independent of pending or failed supplemental count; same-row Retry', 'RNW synthetic', 'visual/wave-44/expo-org-pharmacies/PHASE4_WAVE44_EXPO_ORGANIZATION_PHARMACY_COUNTS.md', '/organization/pharmacies', 'visual/wave-44/expo-org-pharmacies/glyph-before/slow-enrichment-blocks-cards-390.png', 'visual/wave-44/expo-org-pharmacies/glyph-after/cards-before-slow-count-390.png'),
    ('expo', '/organization/pharmacies/claims', 'organisation administrator with claim authority', 'history pending, 503, denial, genuine empty, keyboard Retry and late old-scope read', 'RNW synthetic', 'PHASE4_WAVE45_ORGANIZATION_CLAIM_ACTIVITY.md', '/organization/pharmacies/claims', 'visual/wave-45/before-failure-320.png', 'visual/wave-45/after-failure-320.png'),
    ('expo', '/workforce/leave-balances', 'signed-in worker or authorised pharmacy manager', 'targeted worker/authority read recovery, paused private manager controls, retained pending command and later eligibility confirmation', 'RNW synthetic and mounted workspace', 'PHASE4_WAVE46_LEAVE_BALANCE_READ_STATES.md'),
    ('expo', '/offer-requirements/:id', 'signed-in worker', 'temporary link recovery, terminal safe exit, malformed link and revoked visibility', 'RNW synthetic', 'PHASE4_WAVE47_OFFER_REQUIREMENTS_LINKS.md', '/offer-requirements/18', 'visual/wave-47/transient-before-320.png', 'visual/wave-47/transient-after-320.png'),
    ('expo', '/attendance/published-roster', 'signed-in worker', 'temporary or malformed read retry, denied safe exit, true empty, confirmed healthy and status-only acknowledgement recovery', 'RNW synthetic and mounted', 'PHASE4_WAVE48_PUBLISHED_WORKER_ROSTER.md', '/attendance/published-roster', 'visual/wave-48/transient-before-320.png', 'visual/wave-48/transient-after-320.png'),
    ('vite', '/dashboard/pharmacist/shifts/confirmed', 'authenticated pharmacist worker', 'preserved current document intent after scoped transient error; terminal denial and delayed old scope disallowed', 'built Chromium synthetic', 'PHASE4_WAVE49_WEB_CONFIRMED_BOOKINGS.md', '/dashboard/pharmacist/shifts/confirmed?documents=1611', 'visual/wave-49/before-outage-390.png', 'visual/wave-49/after-outage-390.png'),
    ('vite', '/dashboard/otherstaff/shifts/confirmed', 'authenticated Other Staff worker', 'literal server-issued document link, same-worker GET retry and verified document destination', 'built Chromium synthetic', 'PHASE4_WAVE49_WEB_CONFIRMED_BOOKINGS.md', '/dashboard/otherstaff/shifts/confirmed?documents=1611'),
    ('kiosk', '/kiosk.html', 'terminal operator', 'native startup status unknown versus explicit paired/unpaired, one keyboard check, no reader/setup until verified', 'built Chromium with synthetic bridge', 'PHASE4_WAVE50_KIOSK_STARTUP_RECOVERY.md', '/kiosk.html', '', 'visual/wave-50/startup-unavailable-390.png'),
    ('vite', '/dashboard/booking-cancellation-referral', 'signed-in invited worker', 'temporary invitation read retry and terminal local booking/cases exit; no repeated denied read on focus', 'built Chromium synthetic and mounted', 'PHASE4_WAVE51_REPLACEMENT_INVITATION_RECOVERY.md', '/dashboard/booking-cancellation-referral', '', 'visual/wave-51/expired-after-390.png'),
]
for x in curated:
    add(*x)

base_linked = {(x['platform'], x['route']) for x in base if x['direct_baseline_evidence'] != 'inventory-only'}
route_columns = ['platform', 'route', 'journeys', 'intended_role', 'kind', 'template_candidate', 'alias_target',
                 'route_source', 'direct_baseline_evidence', 'baseline_proof', 'indexed_later_state_rows',
                 'indexed_later_proof_kinds', 'indexed_later_evidence_refs', 'evidence_index_status',
                 'installed_acceptance']
with (out / 'PHASE4_SCREEN_AND_STATE_COVERAGE.csv').open('w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=route_columns)
    w.writeheader()
    for x in base:
        k = (x['platform'], x['route'])
        refs = joined[k]
        w.writerow({**{v: x[v] for v in route_columns if v in x},
                    'indexed_later_state_rows': len(refs),
                    'indexed_later_proof_kinds': ' | '.join(sorted({p['proof_kind'] for p in refs})),
                    'indexed_later_evidence_refs': ' | '.join(sorted({p['evidence_ref'] for p in refs})),
                    'evidence_index_status': 'SCOPED_EVIDENCE_LINKED' if k in base_linked or refs else 'NO_EXACT_LINK_IN_THIS_INDEX',
                    'installed_acceptance': 'NOT_VERIFIED_ON_PHASE4_CANDIDATE'})
state_cols = ['platform', 'route', 'exact_entry', 'role', 'state', 'proof_kind', 'evidence_ref', 'before', 'after']
with (out / 'PHASE4_EXACT_ROUTE_EVIDENCE_INDEX.csv').open('w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=state_cols)
    w.writeheader()
    for k in sorted(joined):
        w.writerows(joined[k])

later = {k for k, v in joined.items() if v}
totals = dict(route_patterns=len(keys), baseline_exact_route_links=len(base_linked),
              exact_keys_with_later_links=len(later), additional_later_route_links=len(later - base_linked),
              exact_route_links_floor=len(later | base_linked), indexed_later_state_rows=sum(len(r) for r in joined.values()),
              counts=dict(Counter(x['platform'] for x in base)), unjoined=unjoined)
(out / 'index-receipt.json').write_text(json.dumps(totals, indent=2)+'\n')
print(json.dumps(totals, indent=2))
