import { expect, it } from 'vitest';
import { intersectNamedPatternAudience, namedPatternAutomaticDates, namedPatternAutomaticIssue } from './namedPatterns';

it('requires verified current public eligibility and preserves the current tier order', () => {
    const current = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION', 'PLATFORM'];
    expect(intersectNamedPatternAudience(current)).toEqual(['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION']);
    expect(intersectNamedPatternAudience(current, ['PLATFORM', 'REGION', 'LOCUM_CASUAL'])).toEqual(['LOCUM_CASUAL', 'REGION', 'PLATFORM']);
    expect(intersectNamedPatternAudience(current, [])).toEqual([]);
    expect(namedPatternAutomaticIssue(current, 'LOCUM_CASUAL', '', null)).toContain('region');
    expect(namedPatternAutomaticIssue(current, 'REGION', 'north', 'not verified')).toContain('verified');
    expect(namedPatternAutomaticIssue(current, 'PLATFORM', 'north', null)).toContain('turn automatic widening off');
});

it('calculates an elapsed absolute 12-hour cadence across a daylight-saving boundary', () => {
    const tiers = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM'];
    const review = Date.parse('2026-10-03T13:00:00Z');
    expect(namedPatternAutomaticDates(tiers, 'FULL_PART_TIME', 12, review)).toEqual({
        LOCUM_CASUAL: '2026-10-04T01:00:00.000Z',
        PLATFORM: '2026-10-04T13:00:00.000Z',
    });
    expect(namedPatternAutomaticDates(tiers, 'PLATFORM', 12, review)).toEqual({});
    expect(namedPatternAutomaticDates(tiers, 'UNKNOWN', 12, review)).toEqual({});
    expect(namedPatternAutomaticDates(tiers, 'FULL_PART_TIME', 3, review)).toEqual({});
});
