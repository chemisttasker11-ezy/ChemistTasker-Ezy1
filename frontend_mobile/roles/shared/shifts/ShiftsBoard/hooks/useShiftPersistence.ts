// useShiftPersistence - Mobile AsyncStorage version
// Exact logic from web with AsyncStorage instead of localStorage

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Shift } from '@chemisttasker/shared-core';
import { readShiftMarkers, writeShiftMarkers } from '@/features/nextShift/offlineShiftMarkers';
import { getSessionGeneration } from '@/utils/authSession';
import {
    APPLIED_SLOT_STORAGE_KEY,
    APPLIED_STORAGE_KEY,
    REJECTED_SHIFT_STORAGE_KEY,
    REJECTED_SLOT_STORAGE_KEY,
    SAVED_STORAGE_KEY,
    shiftStorageKey,
} from '../constants';

type UseShiftPersistenceParams = {
    shifts: Shift[];
    /** useShiftSurface().scopeKey: markers are stored per persona, workspace, pharmacy and user. */
    scopeKey: string;
    disableLocalPersistence?: boolean;
    savedFeatureEnabled: boolean;
    savedShiftIdsProp?: number[];
    initialAppliedShiftIds?: number[];
    initialAppliedSlotIds?: number[];
    initialRejectedShiftIds?: number[];
    initialRejectedSlotIds?: number[];
};

export const useShiftPersistence = ({
    shifts,
    scopeKey,
    disableLocalPersistence,
    savedFeatureEnabled,
    savedShiftIdsProp,
    initialAppliedShiftIds,
    initialAppliedSlotIds,
    initialRejectedShiftIds,
    initialRejectedSlotIds,
}: UseShiftPersistenceParams) => {
    const [savedShiftIds, setSavedShiftIds] = useState<Set<number>>(new Set(savedShiftIdsProp ?? []));
    const [appliedShiftIds, setAppliedShiftIds] = useState<Set<number>>(new Set(initialAppliedShiftIds ?? []));
    const [appliedSlotIds, setAppliedSlotIds] = useState<Set<number>>(new Set(initialAppliedSlotIds ?? []));
    const [rejectedShiftIds, setRejectedShiftIds] = useState<Set<number>>(new Set(initialRejectedShiftIds ?? []));
    const [rejectedSlotIds, setRejectedSlotIds] = useState<Set<number>>(new Set(initialRejectedSlotIds ?? []));
    const [isHydrated, setIsHydrated] = useState(false);
    // The board remounts per scope (ShiftsBoard keys on scopeKey), so the keys are fixed for this mount.
    const SAVED_KEY = shiftStorageKey(SAVED_STORAGE_KEY, scopeKey);
    const APPLIED_KEY = shiftStorageKey(APPLIED_STORAGE_KEY, scopeKey);
    const APPLIED_SLOT_KEY = shiftStorageKey(APPLIED_SLOT_STORAGE_KEY, scopeKey);
    const REJECTED_SHIFT_KEY = shiftStorageKey(REJECTED_SHIFT_STORAGE_KEY, scopeKey);
    const REJECTED_SLOT_KEY = shiftStorageKey(REJECTED_SLOT_STORAGE_KEY, scopeKey);

    const savedLoadRef = useRef(false);
    const markersLoadRef = useRef(false);
    const [session] = useState(getSessionGeneration);
    const mounted = useRef(true);
    const isCurrent = useCallback(() => mounted.current && session === getSessionGeneration(), [session]);
    const latestProps = useRef({ initialAppliedShiftIds, initialAppliedSlotIds, initialRejectedShiftIds, initialRejectedSlotIds });
    useLayoutEffect(() => {
        latestProps.current = { initialAppliedShiftIds, initialAppliedSlotIds, initialRejectedShiftIds, initialRejectedSlotIds };
    }, [initialAppliedShiftIds, initialAppliedSlotIds, initialRejectedShiftIds, initialRejectedSlotIds]);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const appliedShiftPropKey = useMemo(() => (initialAppliedShiftIds ?? []).join(','), [initialAppliedShiftIds]);
    const appliedSlotPropKey = useMemo(() => (initialAppliedSlotIds ?? []).join(','), [initialAppliedSlotIds]);
    const rejectedShiftPropKey = useMemo(() => (initialRejectedShiftIds ?? []).join(','), [initialRejectedShiftIds]);
    const rejectedSlotPropKey = useMemo(() => (initialRejectedSlotIds ?? []).join(','), [initialRejectedSlotIds]);

    useEffect(() => {
        if (savedShiftIdsProp && savedFeatureEnabled) {
            setSavedShiftIds(new Set(savedShiftIdsProp));
            savedLoadRef.current = true;
        }
    }, [savedShiftIdsProp, savedFeatureEnabled]);

    // hydrate persisted markers
    useEffect(() => {
        if (markersLoadRef.current) return;
        markersLoadRef.current = true;
        (async () => {
            if (!disableLocalPersistence && savedFeatureEnabled && !savedShiftIdsProp && !savedLoadRef.current) {
                const saved = await readShiftMarkers(SAVED_KEY, isCurrent).catch(() => []);
                if (!isCurrent()) return;
                setSavedShiftIds(new Set(saved));
                savedLoadRef.current = true;
            }
            if (!disableLocalPersistence) {
                try {
                    const appliedShifts = await readShiftMarkers(APPLIED_KEY, isCurrent);
                    if (isCurrent() && latestProps.current.initialAppliedShiftIds === undefined) setAppliedShiftIds(new Set(appliedShifts));
                } catch { }
                try {
                    const appliedSlots = await readShiftMarkers(APPLIED_SLOT_KEY, isCurrent);
                    if (isCurrent() && latestProps.current.initialAppliedSlotIds === undefined) setAppliedSlotIds(new Set(appliedSlots));
                } catch { }
                try {
                    const rejShifts = await readShiftMarkers(REJECTED_SHIFT_KEY, isCurrent);
                    if (isCurrent() && latestProps.current.initialRejectedShiftIds === undefined) setRejectedShiftIds(new Set(rejShifts));
                } catch { }
                try {
                    const rejSlots = await readShiftMarkers(REJECTED_SLOT_KEY, isCurrent);
                    if (isCurrent() && latestProps.current.initialRejectedSlotIds === undefined) setRejectedSlotIds(new Set(rejSlots));
                } catch { }
            }
            if (isCurrent()) setIsHydrated(true);
        })();
    }, [savedShiftIdsProp, savedFeatureEnabled, disableLocalPersistence, SAVED_KEY, APPLIED_KEY, APPLIED_SLOT_KEY, REJECTED_SHIFT_KEY, REJECTED_SLOT_KEY, isCurrent]);

    // persist saved markers
    useEffect(() => {
        if (!isHydrated || disableLocalPersistence || savedShiftIdsProp || !savedFeatureEnabled) return;
        void writeShiftMarkers(SAVED_KEY, savedShiftIds, isCurrent).catch(() => null);
    }, [isHydrated, savedShiftIds, savedShiftIdsProp, disableLocalPersistence, savedFeatureEnabled, SAVED_KEY, isCurrent]);

    // keep in sync with parent props (backend interests)
    useEffect(() => {
        setAppliedShiftIds(new Set(initialAppliedShiftIds ?? []));
    }, [appliedShiftPropKey]);
    useEffect(() => {
        setAppliedSlotIds(new Set(initialAppliedSlotIds ?? []));
    }, [appliedSlotPropKey]);
    useEffect(() => {
        setRejectedShiftIds(new Set(initialRejectedShiftIds ?? []));
    }, [rejectedShiftPropKey]);
    useEffect(() => {
        setRejectedSlotIds(new Set(initialRejectedSlotIds ?? []));
    }, [rejectedSlotPropKey]);

    useEffect(() => {
        if (!isHydrated || disableLocalPersistence) return;
        void writeShiftMarkers(APPLIED_KEY, appliedShiftIds, isCurrent).catch(() => null);
    }, [isHydrated, appliedShiftIds, disableLocalPersistence, APPLIED_KEY, isCurrent]);
    useEffect(() => {
        if (!isHydrated || disableLocalPersistence) return;
        void writeShiftMarkers(APPLIED_SLOT_KEY, appliedSlotIds, isCurrent).catch(() => null);
    }, [isHydrated, appliedSlotIds, disableLocalPersistence, APPLIED_SLOT_KEY, isCurrent]);
    useEffect(() => {
        if (!isHydrated || disableLocalPersistence) return;
        void writeShiftMarkers(REJECTED_SHIFT_KEY, rejectedShiftIds, isCurrent).catch(() => null);
    }, [isHydrated, rejectedShiftIds, disableLocalPersistence, REJECTED_SHIFT_KEY, isCurrent]);
    useEffect(() => {
        if (!isHydrated || disableLocalPersistence) return;
        void writeShiftMarkers(REJECTED_SLOT_KEY, rejectedSlotIds, isCurrent).catch(() => null);
    }, [isHydrated, rejectedSlotIds, disableLocalPersistence, REJECTED_SLOT_KEY, isCurrent]);

    // Drop local caches for shifts that no longer exist in the latest list
    useEffect(() => {
        if (!isHydrated) return;
        const liveIds = new Set(shifts.map((s) => s.id));
        setAppliedShiftIds((prev) => new Set([...prev].filter((id) => liveIds.has(id))));
        setRejectedShiftIds((prev) => new Set([...prev].filter((id) => liveIds.has(id))));
        // Saved bookmarks can be absent from a filtered/paginated board. Their
        // own bounded lifetime, explicit removal or server props own expiry.
    }, [shifts, isHydrated]);

    // Whenever shifts change (e.g., after server refetch), wipe any locally persisted state for IDs that disappeared.
    useEffect(() => {
        if (!isHydrated) return;
        const liveIds = new Set(shifts.map((s) => s.id));
        if (!disableLocalPersistence) {
            void writeShiftMarkers(APPLIED_KEY, [...appliedShiftIds].filter((id) => liveIds.has(id)), isCurrent).catch(() => null);
            void writeShiftMarkers(REJECTED_SHIFT_KEY, [...rejectedShiftIds].filter((id) => liveIds.has(id)), isCurrent).catch(() => null);
            // Slot ids are not shift ids. Backend slot props and cache expiry
            // own slot-marker cleanup; filtering them against shift ids loses valid state.
        }
    }, [shifts, isHydrated, disableLocalPersistence, appliedShiftIds, appliedSlotIds, rejectedShiftIds, rejectedSlotIds, APPLIED_KEY, APPLIED_SLOT_KEY, REJECTED_SHIFT_KEY, REJECTED_SLOT_KEY, isCurrent]);

    return {
        savedShiftIds,
        setSavedShiftIds,
        appliedShiftIds,
        setAppliedShiftIds,
        appliedSlotIds,
        setAppliedSlotIds,
        rejectedShiftIds,
        setRejectedShiftIds,
        rejectedSlotIds,
        setRejectedSlotIds,
        isHydrated,
    };
};
