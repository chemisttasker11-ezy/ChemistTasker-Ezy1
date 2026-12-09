import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '@mui/material';
import { Link } from 'react-router-dom';
import { ApiError, getFulfillmentCheckoutStatus } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../../../landing_next/shared/browser-session';

type Outcome = Awaited<ReturnType<typeof getFulfillmentCheckoutStatus>>['status'];
type Notice = { state: Outcome | 'checking' | 'retryable' | 'unavailable'; text: string };
const checking: Notice = { state: 'checking', text: 'Checking recorded booking status…' };
const retryable: Notice = { state: 'retryable', text: 'We couldn’t check this booking. Check its status before paying again.' };
const unavailable: Notice = { state: 'unavailable', text: 'This checkout can’t be verified here. Review your confirmed shifts before paying again.' };
const checkoutReference = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const knownOutcomes: ReadonlySet<string> = new Set(['pending', 'booked', 'expired', 'refunded', 'reconciliation']);

export default function CheckoutReturnNotice({ shiftId, checkoutId, centrePath, centreSearch, scope, ready, matchesKnownSite }: {
    shiftId: number | null;
    checkoutId: string | null;
    centrePath: string;
    centreSearch: string;
    scope: string;
    ready: boolean;
    matchesKnownSite: boolean;
}) {
    const exact = shiftId != null && Number.isSafeInteger(shiftId) && shiftId > 0
        && checkoutId != null && checkoutReference.test(checkoutId);
    const [notice, setNotice] = useState(exact ? checking : unavailable);
    const [revision, setRevision] = useState(0);
    const inFlight = useRef(false);
    const originScope = useRef<string | null>(null);
    const sameScope = matchesKnownSite && (originScope.current == null || originScope.current === scope);

    useEffect(() => {
        if (!exact || !ready || !sameScope) return;
        originScope.current = scope;
        let active = true;
        const generation = getSessionGeneration();
        const settle = (next: Notice) => {
            if (!active || generation !== getSessionGeneration()) return;
            inFlight.current = false;
            setNotice(next);
        };
        inFlight.current = true;
        setNotice(checking);
        getFulfillmentCheckoutStatus(shiftId, checkoutId).then(result => {
            settle(result && knownOutcomes.has(result.status) && typeof result.message === 'string' && result.message.trim()
                ? { state: result.status, text: result.message }
                : retryable);
        }).catch((error: unknown) => {
            const unavailableStatus = error instanceof ApiError && (error.status === 403 || error.status === 404);
            settle(unavailableStatus ? unavailable : retryable);
        });
        return () => { active = false; };
    }, [exact, shiftId, checkoutId, revision, ready, sameScope, scope]);

    const refresh = () => {
        if (!ready || !sameScope || !exact || inFlight.current) return;
        inFlight.current = true;
        setNotice(checking);
        setRevision(previous => previous + 1);
    };
    const { state, text } = !exact || !sameScope ? unavailable : !ready ? checking : notice;
    const checkAgain = state === 'checking' || state === 'retryable' || state === 'pending' || state === 'reconciliation';
    const reviewBookings = state === 'booked' || state === 'refunded' || state === 'unavailable';
    const severity = state === 'booked' ? 'success'
        : state === 'reconciliation' || state === 'retryable' || state === 'unavailable' ? 'warning' : 'info';

    return <Alert severity={severity} role="status" sx={{
        mb: 2, display: 'grid', alignItems: 'start',
        gridTemplateColumns: { xs: 'auto minmax(0, 1fr)', sm: 'auto minmax(0, 1fr) auto' },
        '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' },
        '& .MuiAlert-action': { gridColumn: { xs: 2, sm: 3 }, justifySelf: 'end', p: 0, m: 0 },
    }} action={checkAgain ? <Button color="inherit" size="small" sx={{ minHeight: 44 }}
        aria-disabled={state === 'checking'} onClick={refresh}>Check booking status</Button>
        : reviewBookings ? <Button color="inherit" size="small" sx={{ minHeight: 44 }}
            component={Link} to={{ pathname: `${centrePath}/confirmed`, search: centreSearch }}>View confirmed shifts</Button>
        : <Button color="inherit" size="small" sx={{ minHeight: 44 }}
            component={Link} to={{ pathname: `${centrePath}/active`, search: centreSearch }}>Review active shifts</Button>}>
        {text}
    </Alert>;
}
