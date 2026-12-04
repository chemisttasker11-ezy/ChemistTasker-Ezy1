import type { ShiftSurface } from './shiftSurface';

const routeId = (value: unknown): number | null => {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) ? id : null;
};

export type HistoryShiftCopyParams = { kind: 'history'; sourceId: number; pharmacyId: number } | { kind: 'invalid' };

/** A copy link may carry only the two identifiers, never posting or checkout inputs. */
export function readHistoryShiftCopyParams(params: Record<string, unknown>): HistoryShiftCopyParams | null {
    if (params.copyFromShiftId === undefined) return null;
    const sourceId = routeId(params.copyFromShiftId);
    const pharmacyId = routeId(params.pharmacyId);
    if (!sourceId || !pharmacyId || Object.keys(params).some(key =>
        key !== 'copyFromShiftId' && key !== 'pharmacyId' && params[key] !== undefined)) return { kind: 'invalid' };
    return { kind: 'history', sourceId, pharmacyId };
}

type HistoryCopySurface = Pick<ShiftSurface, 'persona' | 'scopedPharmacyId' | 'canManageShifts' | 'ready'>;

export function historyShiftCopyHref(surface: HistoryCopySurface, sourceId: number, pharmacyId: number) {
    if (!surface.ready || !surface.canManageShifts || !Number.isSafeInteger(sourceId) || sourceId <= 0
        || !Number.isSafeInteger(pharmacyId) || pharmacyId <= 0
        || (surface.scopedPharmacyId != null && surface.scopedPharmacyId !== pharmacyId)) return null;
    const params = { pharmacyId: String(pharmacyId), copyFromShiftId: String(sourceId) };
    if (surface.persona === 'admin' && surface.scopedPharmacyId === pharmacyId)
        return { pathname: '/admin/[pharmacyId]/post-shift' as const, params };
    if (surface.persona === 'owner') return { pathname: '/owner/post-shift' as const, params };
    if (surface.persona === 'organization') return { pathname: '/organization/post-shift' as const, params };
    return null;
}
