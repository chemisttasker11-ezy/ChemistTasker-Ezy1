import { useState, useEffect, useCallback, useRef } from 'react';
import { ApiError, type Shift, fetchActiveShifts, fetchPosterShiftDetailService } from '@chemisttasker/shared-core';

interface UseShiftsDataParams {
    shiftId?: number | null;
}

export function useShiftsData({ shiftId }: UseShiftsDataParams) {
    const [shifts, setShifts] = useState<Shift[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<'unavailable' | 'retryable' | null>(null);
    const readVersion = useRef(0);

    const loadShifts = useCallback(async () => {
        const version = ++readVersion.current;
        setLoading(true);
        setError(null);
        try {
            if (shiftId != null) {
                const detail = await fetchPosterShiftDetailService(shiftId);
                if (version !== readVersion.current) return;
                // Do not substitute a different posting for the one in the URL.
                if (detail?.id !== shiftId) throw new Error('Unexpected shift details');
                setShifts([detail]);
            } else {
                const data = await fetchActiveShifts();
                if (version === readVersion.current) setShifts(data || []);
            }
        } catch (error) {
            if (version !== readVersion.current) return;
            setShifts([]);
            // 404 can also conceal a protected record. Give both responses the same exit.
            const unavailable = shiftId != null && error instanceof ApiError && (error.status === 403 || error.status === 404);
            setError(unavailable ? 'unavailable' : 'retryable');
        } finally {
            if (version === readVersion.current) setLoading(false);
        }
    }, [shiftId]);

    useEffect(() => {
        void loadShifts();
        return () => { readVersion.current++; };
    }, [loadShifts]);

    return {
        shifts,
        setShifts,
        loading,
        error,
        loadShifts,
    };
}
