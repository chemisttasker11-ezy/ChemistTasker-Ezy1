import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { teamCover, teamCoverTerms, type TeamCoverPreview } from './teamCover';

describe('team cover wire and own-terms contracts', () => {
  it('scopes reads and sends only explicit target decisions and the reviewed fingerprint', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      new Response('{}', { headers: { 'content-type': 'application/json' } }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-session', fetchImpl });
    await teamCover.list(14); await teamCover.preview(7); await teamCover.publish(7); await teamCover.invite(7, 22);
    await teamCover.respond(7, 'ACCEPTED', 'a'.repeat(64)); await teamCover.respond(7, 'DECLINED'); await teamCover.approve(7, 22);
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://example.test/api/v1/attendance/roster/team-cover/?pharmacy_id=14');
    expect(String(fetchImpl.mock.calls[1][0])).toBe('https://example.test/api/v1/attendance/roster/team-cover/7/');
    expect(fetchImpl.mock.calls.slice(2).map(([, options]) => JSON.parse(String(options?.body)))).toEqual([
      { action: 'PUBLISH' }, { action: 'INVITE', target_id: 22 },
      { action: 'ACCEPTED', expected_version: 'a'.repeat(64) }, { action: 'DECLINED', expected_version: '' },
      { request_id: 7, replacement_user_id: 22 },
    ]);
  });
  it('presents the canonical own schedule without borrowing or recalculating a departing worker rate', () => {
    const preview = { snapshot: { terms: { employment_type: 'PART_TIME', rates: {
      weekday: '72.00', saturday: '84.00', public_holiday: '120.00', late_night: null,
    } } } } as TeamCoverPreview;
    expect(teamCoverTerms(preview)).toEqual(['Your part time staff terms apply.', 'Weekday: $72.00/hour',
      'Saturday: $84.00/hour', 'Public holiday: $120.00/hour']);
    expect(teamCoverTerms({ snapshot: { terms: { employment_type: 'CASUAL', payroll_enabled: false } } } as TeamCoverPreview)
      .join(' ')).toContain('pharmacy manages pay');
  });
});
