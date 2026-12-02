import { useLayoutEffect, useRef } from 'react';
import { getSessionGeneration } from '@/utils/authSession';

export function useOfferReviewScope(scope: string) {
    const generation = getSessionGeneration();
    const latest = useRef<{ scope: string; generation: number } | null>(null);
    if (latest.current?.scope !== scope || latest.current.generation !== generation) latest.current = { scope, generation };
    const current = latest.current;
    const mounted = useRef(true);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    return { current, owns: () => mounted.current && latest.current === current && getSessionGeneration() === generation };
}
