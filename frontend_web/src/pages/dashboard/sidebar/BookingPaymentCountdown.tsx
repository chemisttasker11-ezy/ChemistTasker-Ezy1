import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Typography } from '@mui/material';
import { bookingOptionPaymentCountdown, offerPaymentCountdown, selectedBookingPaymentCountdown,
    type FulfillmentFeePreview, type ShiftBookingOption, type ShiftOffer } from '@chemisttasker/shared-core';

const BookingClock = createContext<number | null>(null);

export function BookingPaymentClock({ enabled, children }: { enabled: boolean; children: ReactNode }) {
    const [nowMs, setNowMs] = useState(Date.now);
    useEffect(() => {
        if (!enabled) return;
        setNowMs(Date.now());
        const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
        return () => window.clearInterval(interval);
    }, [enabled]);
    return <BookingClock.Provider value={nowMs}>{children}</BookingClock.Provider>;
}

type CountdownProps = { offer: ShiftOffer } | { option?: ShiftBookingOption };
export function BookingPaymentCountdown(props: CountdownProps) {
    const nowMs = useContext(BookingClock);
    if (nowMs === null) return null;
    const text = 'offer' in props ? offerPaymentCountdown(props.offer, nowMs) : bookingOptionPaymentCountdown(props.option, nowMs);
    if (!text) return null;
    return <Typography component="p" variant="body2" color="text.secondary">
        {text}
    </Typography>;
}

export function SelectedBookingPaymentCountdown({ options, offerIds, quote }: {
    options?: readonly ShiftBookingOption[];
    offerIds: readonly number[];
    quote?: Pick<FulfillmentFeePreview, 'dueAt' | 'free'>;
}) {
    const nowMs = useContext(BookingClock);
    const text = nowMs === null ? null : selectedBookingPaymentCountdown(options, offerIds, nowMs, quote);
    return text ? <Typography component="p" variant="body2" color="text.secondary">{text}</Typography> : null;
}
