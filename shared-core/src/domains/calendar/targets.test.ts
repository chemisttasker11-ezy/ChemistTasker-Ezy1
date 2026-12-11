import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../transport/application', () => ({ fetchApi: vi.fn() }));
import { fetchApi } from '../../transport/application';
import { createTargetsForStores, groupTargetPortfolio, listTargetPortfolio, manageTarget, newTarget, type TargetPortfolioRow } from './targets';

const target = (id: number, update: Partial<TargetPortfolioRow> = {}): TargetPortfolioRow => ({
    id, pharmacy_id: id, pharmacy_name: `Store ${id}`, comparison_key: 'scripts', title: 'Scripts dispensed',
    period: 'weekly', unit: 'count', period_start: '2026-12-07', period_end: '2026-12-13',
    total: '3', goal: '10', mine: '1', can_record: true, ...update,
});

beforeEach(() => vi.clearAllMocks());

describe('Calendar target comparison', () => {
    it('shows matching periods and measures, keeps raw decimal values, and sorts by pharmacy', () => {
        const a = target(1), b = target(2, { goal: '20' });
        const groups = groupTargetPortfolio([b, a, target(3, { comparison_key: 'sales', unit: 'aud' }),
            target(4, { period_start: '2026-12-14', period_end: '2026-12-20' })]);
        expect(groups).toHaveLength(1);
        expect(groups[0].rows).toEqual([a, b]);
    });

    it('does not compare ambiguous duplicate stores, unmatched customs, or different units', () => {
        expect(groupTargetPortfolio([target(1), target(2, { pharmacy_id: 1 }), target(3)])).toEqual([]);
        expect(groupTargetPortfolio([target(1, { comparison_key: '' }), target(2, { comparison_key: '' })])).toEqual([]);
        expect(groupTargetPortfolio([target(1), target(2, { unit: 'aud' })])).toEqual([]);
    });
});

describe('Calendar target management transport', () => {
    it('passes the civil date and cancellation to the portfolio endpoint', async () => {
        vi.mocked(fetchApi).mockResolvedValue({ pharmacies: [], items: [] });
        const { signal } = new AbortController();
        await expect(listTargetPortfolio('2026-12-13', signal)).resolves.toEqual({ pharmacies: [], items: [] });
        expect(fetchApi).toHaveBeenCalledWith('/calendar-targets/portfolio/?date=2026-12-13', { signal });
    });

    it('rejects a malformed list rather than rendering false empty scope', async () => {
        vi.mocked(fetchApi).mockResolvedValue({ items: [] });
        await expect(listTargetPortfolio()).rejects.toThrow('Store comparison is unavailable.');
    });

    it('uses atomic multi-store creation and sends an explicit goal-effective period', async () => {
        const fields = { ...newTarget('2026-12-11'), title: 'Scripts dispensed', goal: '20', roles: ['PHARMACIST'] };
        await createTargetsForStores([4, 12], fields);
        expect(fetchApi).toHaveBeenLastCalledWith('/calendar-targets/portfolio/', { method: 'POST', body: JSON.stringify({ pharmacy_ids: [4, 12], target: fields }) });
        await manageTarget(4, 22, { action: 'adjust', goal: '25', effective: 'next' });
        expect(fetchApi).toHaveBeenLastCalledWith('/calendar-targets/4/22/manage/', {
            method: 'POST', body: '{"action":"adjust","goal":"25","effective":"next"}',
        });
    });
});
