import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import {
    Shift,
    ShiftMemberStatus,
    EscalationLevelKey,
    fetchShiftInterests,
    fetchShiftMemberStatus,
} from '@chemisttasker/shared-core';
import { MemberSlotIssue, TabDataState } from '../types';
import { deriveLevelSequence, getCurrentLevelKey, PUBLIC_LEVEL_KEY } from '../utils/shiftHelpers';

export type CandidateReadScope = {
    pharmacyId: number;
    session: number;
    readSession: () => number;
};
const EMPTY_TAB_DATA: Record<string, TabDataState> = {};

function memberSlotFailure(error: unknown): MemberSlotIssue {
    const problem = error as { status?: number; response?: { status?: number } } | null;
    return [401, 403, 404].includes(problem?.status ?? problem?.response?.status ?? 0) ? 'unavailable' : 'retryable';
}

export function useTabData(
    shifts: Shift[],
    selectedLevelByShift: Record<number, EscalationLevelKey>,
    getTabKey: (shiftId: number, levelKey: EscalationLevelKey) => string,
    candidateScope: CandidateReadScope | null = null,
    selectedSlotByShift: Record<number, number> = {}
) {
    const [store, setStore] = useState({ scope: candidateScope, data: EMPTY_TAB_DATA });
    const tabData = store.scope === candidateScope ? store.data : EMPTY_TAB_DATA;
    const generations = useRef<Record<string, number>>({});
    const active = useRef(false);
    const latest = useRef({ scope: candidateScope, shifts, tabData, selectedLevelByShift, selectedSlotByShift });
    latest.current = { scope: candidateScope, shifts, tabData, selectedLevelByShift, selectedSlotByShift };
    const inFlight = useRef(new Map<string, object>());
    const current = useCallback(() => active.current && latest.current.scope === candidateScope
        && (!candidateScope || candidateScope.readSession() === candidateScope.session), [candidateScope]);
    const setTabData = useCallback<React.Dispatch<React.SetStateAction<Record<string, TabDataState>>>>(
        (update) => setStore(prev => {
            if (!current()) return prev;
            const previous = prev.scope === candidateScope ? prev.data : EMPTY_TAB_DATA;
            const data = typeof update === 'function' ? update(previous) : update;
            return data === previous && prev.scope === candidateScope ? prev : { scope: candidateScope, data };
        }), [candidateScope, current]
    );
    useLayoutEffect(() => {
        active.current = true;
        const requests = inFlight.current;
        return () => { active.current = false; requests.clear(); };
    }, []);

    const loadTabDataForShift = useCallback(
        async (shift: Shift, levelKey: EscalationLevelKey) => {
            if (!current()) return;
            if (candidateScope && (shift.pharmacyId ?? shift.pharmacy ?? shift.pharmacyDetail?.id) !== candidateScope.pharmacyId) return;
            const key = getTabKey(shift.id, levelKey);
            const generation = (generations.current[key] ?? 0) + 1;
            generations.current[key] = generation;
            setTabData(prev => ({ ...prev, [key]: { loading: true, error: null } }));

            try {
                // Public/platform: interests/rejections
                if (levelKey === PUBLIC_LEVEL_KEY) {
                    const interests = await fetchShiftInterests({ shiftId: shift.id });
                    if (!current() || generations.current[key] !== generation) return;
                    const interestsBySlot: Record<number, any[]> = {};
                    (shift.slots || []).forEach(slot => {
                        interestsBySlot[slot.id] = interests.filter((i: any) => i.slotId === slot.id || i.slotId == null);
                    });

                    setTabData(prev => ({
                        ...prev,
                        [key]: {
                            loading: false,
                            interestsAll: interests,
                            interestsBySlot,
                        },
                    }));
                    return;
                }

                // Community/other levels: member status by slot
                const membersBySlotEntries = await Promise.all(
                    (shift.slots || []).map(async slot => {
                        try {
                            const members = await fetchShiftMemberStatus(shift.id, {
                                slotId: slot.id,
                                visibility: levelKey,
                            });
                            return { id: slot.id, members };
                        } catch (error) {
                            return { id: slot.id, issue: memberSlotFailure(error) };
                        }
                    })
                );

                const membersBySlot: Record<number, ShiftMemberStatus[]> = {};
                const memberSlotIssues: Record<number, MemberSlotIssue> = {};
                for (const result of membersBySlotEntries) {
                    if (result.members) membersBySlot[result.id] = result.members;
                    else if (result.issue) memberSlotIssues[result.id] = result.issue;
                }

                const members = shift.slots?.length
                    ? membersBySlotEntries.flatMap(result => result.members ?? [])
                    : await fetchShiftMemberStatus(shift.id, { visibility: levelKey });
                if (!current() || generations.current[key] !== generation) return;

                setTabData(prev => ({
                    ...prev,
                    [key]: {
                        loading: false,
                        membersBySlot,
                        memberSlotIssues: candidateScope ? memberSlotIssues : undefined,
                        members,
                    },
                }));
            } catch (error) {
                if (!current() || generations.current[key] !== generation) return;
                console.error('Failed to load tab data', error);
                setTabData(prev => ({ ...prev, [key]: { loading: false,
                    error: 'Could not load all applicants. Please try again.' } }));
            }
        },
        [candidateScope, current, getTabKey, setTabData]
    );

    const retryMemberSlot = useCallback(async (shiftId: number, slotId: number, level: EscalationLevelKey, viewLevel: EscalationLevelKey) => {
        if (!candidateScope || !current() || level === PUBLIC_LEVEL_KEY) return;
        const shift = latest.current.shifts.find(row => row.id === shiftId);
        if (!shift || (shift.pharmacyId ?? shift.pharmacy ?? shift.pharmacyDetail?.id) !== candidateScope.pharmacyId
            || (latest.current.selectedSlotByShift[shiftId] ?? shift.slots?.[0]?.id) !== slotId
            || viewLevel === PUBLIC_LEVEL_KEY
            || (latest.current.selectedLevelByShift[shiftId] ?? getCurrentLevelKey(shift)) !== viewLevel
            || !shift.slots?.some(slot => slot.id === slotId)
            || !deriveLevelSequence(getCurrentLevelKey(shift), shift.allowedEscalationLevels).some(allowed => allowed === level)) return;
        const key = getTabKey(shiftId, level);
        if (latest.current.tabData[key]?.memberSlotIssues?.[slotId] !== 'retryable') return;
        const generation = generations.current[key];
        const requestKey = `${key}:${slotId}`;
        if (inFlight.current.has(requestKey)) return;
        const request = {};
        inFlight.current.set(requestKey, request);
        const isCurrent = () => current() && generations.current[key] === generation && inFlight.current.get(requestKey) === request;
        const patch = (issue?: MemberSlotIssue, members?: ShiftMemberStatus[]) => setTabData(prev => {
            const previous = prev[key];
            if (!previous || generations.current[key] !== generation) return prev;
            const memberSlotIssues = { ...previous.memberSlotIssues };
            if (issue) memberSlotIssues[slotId] = issue;
            else delete memberSlotIssues[slotId];
            const membersBySlot = members === undefined ? previous.membersBySlot : { ...previous.membersBySlot, [slotId]: members };
            return { ...prev, [key]: { ...previous, memberSlotIssues, membersBySlot,
                members: (shift.slots ?? []).flatMap(slot => membersBySlot?.[slot.id] ?? []) } };
        });
        patch('checking');
        try {
            const members = await fetchShiftMemberStatus(shiftId, { slotId, visibility: level });
            if (isCurrent()) patch(undefined, members);
        } catch (error) {
            if (isCurrent()) patch(memberSlotFailure(error));
        } finally {
            if (inFlight.current.get(requestKey) === request) inFlight.current.delete(requestKey);
        }
    }, [candidateScope, current, getTabKey, setTabData]);

    useEffect(() => {
        shifts.forEach(shift => {
            const currentLevel = selectedLevelByShift[shift.id] || (shift as any).visibility || PUBLIC_LEVEL_KEY;
            const viewableLevels = deriveLevelSequence(
                getCurrentLevelKey(shift),
                (shift as any).allowedEscalationLevels,
            );
            const levelsToLoad = new Set<EscalationLevelKey>([
                ...viewableLevels,
                currentLevel as EscalationLevelKey,
            ]);
            levelsToLoad.forEach(level => loadTabDataForShift(shift, level));
        });
        return () => {
            Object.keys(generations.current).forEach(key => { generations.current[key] += 1; });
            inFlight.current.clear();
        };
    }, [shifts, selectedLevelByShift, loadTabDataForShift]);

    return { tabData, setTabData, loadTabDataForShift, retryMemberSlot };
}
