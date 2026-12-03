import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** An approximate display clock only; it never changes a booking or checkout. */
export function useBookingPaymentClock(enabled: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!enabled) return;
        let timer: ReturnType<typeof setInterval> | undefined;
        const tick = () => setNow(Date.now());
        const suspend = () => {
            if (timer !== undefined) clearInterval(timer);
            timer = undefined;
        };
        const resume = () => {
            tick();
            if (timer === undefined) timer = setInterval(tick, 10_000);
        };
        if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') resume();
        const state = AppState.addEventListener('change', (status) => {
            if (status === 'active') resume();
            else suspend();
        });
        return () => {
            state.remove();
            suspend();
        };
    }, [enabled]);
    return now;
}
