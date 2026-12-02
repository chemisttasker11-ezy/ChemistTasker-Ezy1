import PrivatePostingDrafts from './PrivatePostingDrafts';
import { regionalEscalationChoices, pharmacistAdvertisingMessage } from '@chemisttasker/shared-core';
import { postingPurchaseDraftSignature, postingPurchaseSelection, restorePrivatePostingDraft, type PrivatePostingDraft, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { usePostingPurchase } from './usePostingPurchase';
import PostingPurchasePanel from './PostingPurchasePanel';
import { ApiError, buildPostingPurchasePayload, buildShiftPostingPayload, buildShiftPostingPreview, validateShiftPostingDraft, haveShiftPostingSlotRatesChanged, getShiftPostingOwnerAdjustedRate, shiftPostingDateWindow, splitPostableDates, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { getApiConfig } from '@chemisttasker/shared-core';
import { isTerminalIntentError, mobilePendingIntentStore } from '../talent-board/pendingPitch';
import NativeShiftBoardPreview from './NativeShiftBoardPreview';
import { expandShiftDraftSlots, reconcileShiftDraftRateRows } from '@chemisttasker/shared-core';
import { normalizeWorkloadTags, pharmacySoftwareDefaults, mergeSoftwareDefaults, type SupportEntry } from '@chemisttasker/shared-core';
import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
import { normalizeShiftRequirements, canNotifyShiftChainMembers, isPrivateShiftBooking, automaticShiftEscalationDates, type ShiftEscalationPlan } from '@chemisttasker/shared-core';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, View, ScrollView, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import {
    Text,
    Button,
    HelperText,
    Snackbar,
} from 'react-native-paper';
import { GuardedDatePickerModal as DatePickerModal, GuardedTimePickerModal as TimePickerModal } from '@/components/security/GuardedModal';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { ContentState } from '@/components/ui';
import { space } from '@/constants/tokens';
import { useShiftSurface } from './useShiftSurface';
import { shiftRoute } from './shiftSurface';
import {
    fetchPharmaciesService,
    fetchWorkerShiftDetailService,
    createOwnerShiftService,
    updateOwnerShiftService,
    calculateShiftRates,
} from '@chemisttasker/shared-core';
import { listShiftDescriptionTemplates, saveShiftDescriptionTemplate, deleteShiftDescriptionTemplate, updatePharmacy } from '@chemisttasker/shared-core';

import {
    BASE_STEP_ORDER,
    type StepKey,
    type RateType,
    type VisibilityTier,
    type VisibilityDates,
    toRateInputString,
    getSlotRateValue,
    firstPresent,
    type SlotEntry,
    type SlotTime,
    type PharmacyOption,
    type ShiftDescriptionTemplate,
    pharmacyHoursForDate,
    toIsoDate,
    toLocalIsoDate,
    pharmacyPostingDate,
    withEscalationDate,
    withEscalationTime,
    getEscalationClock,
    normalizePrefillRole,
    parsePostShiftSearchParams,
    pickScopedPharmacyId,
    pickRetryPostShiftPharmacyId,
    canAccessPostShift,
    type PostShiftRawParams,
    AppliedPrefills,
    computePrefillPlan,
    computeResetFormPrefills,
    type PostShiftFormResetOptions,
    getStablePostShiftParamsKey,
    runPostShiftInitChain,
    shouldTriggerPostShiftInit,
    type PostShiftInitScope,
    validateSlotEntries,
} from './PostShiftScreen.helpers';
import { styles } from './PostShiftScreen.styles';
import { useUnsavedChangesGuard } from '../forms/useUnsavedChangesGuard';
import PostShiftDetailsStep from './PostShiftDetailsStep';
import PostShiftSkillsStep from './PostShiftSkillsStep';
import PostShiftVisibilityStep from './PostShiftVisibilityStep';
import PostShiftProgress from './PostShiftProgress';
import PostShiftPayRateStep from './PostShiftPayRateStep';
import PostShiftTimetableStep from './PostShiftTimetableStep';
import PostShiftFeePreview from './PostShiftFeePreview';

export default function PostShiftScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<PostShiftRawParams & {posting_purchase_id?:string|string[];posting_checkout?:string|string[]}>();
    const surface = useShiftSurface();
    const { user, hasCapability } = useAuth();
    const paramsKey = useMemo(() => getStablePostShiftParamsKey(params), [
        params?.edit,
        params?.pharmacyId,
        params?.pharmacy_id,
        params?.pharmacy,
        params?.dates,
        params?.slot_dates,
        params?.date,
        params?.slot_date,
        params?.role_needed,
        params?.role,
        params?.start_time,
        params?.start,
        params?.end_time,
        params?.end,
        params?.dedicated_user,
        params?.dedicated_user_id,
        params?.visibility,
        params?.employment_type,
        params?.embedded,
    ]);
    const parsedParams = useMemo(() => parsePostShiftSearchParams(params), [paramsKey]);
    const { editingId, routePharmacyId, isEmbedded } = parsedParams;
    const hasAccess = canAccessPostShift(surface, routePharmacyId, hasCapability);
    const roleEditScope = JSON.stringify([user?.id, surface.scopeKey, surface.scopedPharmacyId, routePharmacyId, editingId]);
    const roleEditScopeRef = React.useRef(roleEditScope);
    roleEditScopeRef.current = roleEditScope;

    const loadedVisibilityRef = React.useRef<string | null>(null);
    const loadGenRef = React.useRef(0);
    const appliedPrefillsRef = React.useRef<AppliedPrefills>({});

    useEffect(() => {
        return () => {
            loadGenRef.current += 1;
        };
    }, [roleEditScope]);
    const [loadError, setLoadError] = useState<{ kind: 'pharmacies' | 'shift' | 'access'; message: string } | null>(null);

    const [pharmacies, setPharmacies] = useState<PharmacyOption[]>([]);
    const [pharmacyId, setPharmacyId] = useState<number | ''>('');
    const [pharmaciesLoaded, setPharmaciesLoaded] = useState(false);
    const [roleNeeded, setRoleNeeded] = useState<string>('PHARMACIST');
    const [employmentType, setEmploymentType] = useState<string>('LOCUM');
    const [workloadTags, setWorkloadTags] = useState<string[]>([]);
    const [supportOnShift, setSupportOnShift] = useState<SupportEntry[]>([]);
    const [mustHave, setMustHave] = useState<string[]>([]);
    const [niceToHave, setNiceToHave] = useState<string[]>([]);
    const [hasTravel, setHasTravel] = useState(false);
    const [hasAccommodation, setHasAccommodation] = useState(false);
    const [isUrgent, setIsUrgent] = useState(false);
    const [flexibleTiming, setFlexibleTiming] = useState(false);
    const [singleUserOnly, setSingleUserOnly] = useState(false);
    const [hideName, setHideName] = useState(false);
    const [initialAudience, setInitialAudience] = useState<string>('');
    const [rateType, setRateType] = useState<RateType>('FLEXIBLE');
    const [ownerBonus, setOwnerBonus] = useState('');
    const [slots, setSlots] = useState<SlotEntry[]>([]);
    const [slotDate, setSlotDate] = useState<string>(() => toLocalIsoDate(new Date()));
    const [selectedDates, setSelectedDates] = useState<string[]>([]);
    const [selectedDateTimes, setSelectedDateTimes] = useState<Record<string, { startTime: string; endTime: string }>>({});
    const [slotStart, setSlotStart] = useState('09:00');
    const [slotEnd, setSlotEnd] = useState('17:00');
    const liveTimesRef = React.useRef({ startTime: '09:00', endTime: '17:00' });
    liveTimesRef.current = { startTime: slotStart, endTime: slotEnd };
    const [slotRecurring, setSlotRecurring] = useState(false);
    const [slotRecurringDays, setSlotRecurringDays] = useState<number[]>([]);
    const [slotRecurringEnd, setSlotRecurringEnd] = useState<string>(() => toLocalIsoDate(new Date(Date.now() + 7 * 86400000)));
    const [slotDatePickerOpen, setSlotDatePickerOpen] = useState(false);
    const [recurringEndPickerOpen, setRecurringEndPickerOpen] = useState(false);
    const [escalationPicker, setEscalationPicker] = useState<{ key: keyof VisibilityDates | null; open: boolean }>({ key: null, open: false });
    const [escalationTimePicker, setEscalationTimePicker] = useState<{ key: keyof VisibilityDates | null; open: boolean }>({ key: null, open: false });
    // A custom schedule is not applied until both the date and clock are confirmed.
    const [pendingEscalationDate, setPendingEscalationDate] = useState<string | null>(null);
    const [escalationDates, setEscalationDates] = useState<VisibilityDates>({});
    const [description, setDescription] = useState('');
    const [descriptionTemplate, setDescriptionTemplate] = useState<ShiftDescriptionTemplate | null>(null);
    const [descriptionTemplateLoading, setDescriptionTemplateLoading] = useState(false);
    const [descriptionTemplateError, setDescriptionTemplateError] = useState('');
    const [templateRetry, setTemplateRetry] = useState(0);
    const [descriptionTemplateSaving, setDescriptionTemplateSaving] = useState(false);
    const [descriptionTemplateAutoAppliedKey, setDescriptionTemplateAutoAppliedKey] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const postingBusyRef = React.useRef(false);
    const postingScopeRef = React.useRef(`${surface.scopeKey}:${editingId ?? 'new'}`);
    postingScopeRef.current = `${surface.scopeKey}:${editingId ?? 'new'}`;
    useEffect(() => () => {
        postingScopeRef.current = 'disposed';
    }, []);
    const [error, setError] = useState('');
    const [toast, setToast] = useState('');
    // The route change waits for visible native success feedback. This ref is
    // read only inside event handlers, never during React rendering.
    const postSuccessDestinationRef = React.useRef<string | null>(null);
    const [pharmacyMenuVisible, setPharmacyMenuVisible] = useState(false);
    const [activeStep, setActiveStep] = useState<StepKey>('details');
    const [calendarMonthAnchor, setCalendarMonthAnchor] = useState<Date>(new Date());

    // Rate calculation
    const [slotRateRows, setSlotRateRows] = useState<Array<{ rate: string; status: 'idle' | 'loading' | 'success' | 'error'; error?: string; dirty?: boolean }>>([]);

    // Notification preferences
    const [notifyPharmacyStaff, setNotifyPharmacyStaff] = useState(false);
    const [notifyFavoriteStaff, setNotifyFavoriteStaff] = useState(false);
    const [notifyChainMembers, setNotifyChainMembers] = useState(false);

    // Payment & super
    const [paymentPreference, setPaymentPreference] = useState<'ABN' | 'TFN'>('ABN');
    const [locumSuperIncluded, setLocumSuperIncluded] = useState(true);
    const [superPercent, setSuperPercent] = useState('');
    const [rateWeekday, setRateWeekday] = useState('');
    const [rateSaturday, setRateSaturday] = useState('');
    const [rateSunday, setRateSunday] = useState('');
    const [ratePublicHoliday, setRatePublicHoliday] = useState('');
    const [rateEarlyMorning, setRateEarlyMorning] = useState('');
    const [rateLateNight, setRateLateNight] = useState('');
    const manualRateEdits = React.useRef<{ pharmacyId: number | ''; fields: Set<string> }>({ pharmacyId: '', fields: new Set() });

    // FT/PT specific
    const [ftptPayMode, setFtptPayMode] = useState<'HOURLY' | 'ANNUAL'>('HOURLY');
    const [minHourly, setMinHourly] = useState('');
    const [maxHourly, setMaxHourly] = useState('');
    const [minAnnual, setMinAnnual] = useState('');
    const [maxAnnual, setMaxAnnual] = useState('');

    // Other
    const [savingPharmacyRates, setSavingPharmacyRates] = useState(false);
    const [dedicatedUserId, setDedicatedUserId] = useState<number | null>(null);
    const isPrivateBooking = isPrivateShiftBooking(dedicatedUserId ?? params.dedicated_user);
    const [escalationPlan, setEscalationPlan] = useState<ShiftEscalationPlan>({ mode: 'off', everyHours: 24 });
    const [escalationRegion, setEscalationRegion] = useState('');
    const [vacancyCount, setVacancyCount] = useState('1');
    const [lockedRoleScope, setLockedRoleScope] = useState<string | null>(null);
    const roleLocked = editingId != null && lockedRoleScope === roleEditScope;

    const isLocumLike = useMemo(
        () => employmentType === 'LOCUM' || employmentType === 'CASUAL',
        [employmentType]
    );
    const canPostAnonymously = useMemo(
        () => !isPrivateBooking && ['ORG_CHAIN', 'PLATFORM'].includes(initialAudience),
        [initialAudience, isPrivateBooking]
    );
    const hasOutsidePharmacyMemberAudience = useMemo(
        () => !isPrivateBooking && (initialAudience !== 'FULL_PART_TIME' || Object.values(escalationDates).some(Boolean)),
        [escalationDates, initialAudience, isPrivateBooking]
    );
    const getEmploymentLabel = useCallback(
        (value: string) => {
            if (value === 'LOCUM') return roleNeeded === 'PHARMACIST' ? 'Locum' : 'Casual';
            if (value === 'FULL_TIME') return 'Full-Time';
            if (value === 'PART_TIME') return 'Part-Time';
            return value.replace('_', ' ');
        },
        [roleNeeded]
    );
    const stepOrder = useMemo<StepKey[]>(
        () => [...BASE_STEP_ORDER, ...(isLocumLike ? (['timetable'] as StepKey[]) : []), 'payrate', 'review'],
        [isLocumLike]
    );
    const canSubmit = useMemo(() => Boolean(pharmacyId && (!isLocumLike || slots.length > 0)), [pharmacyId, isLocumLike, slots.length]);
    const initialSlotsJsonRef = React.useRef<string | null>(null);
    const initialRatesJsonRef = React.useRef<string | null>(null);

    const resetForm = useCallback((options?: PostShiftFormResetOptions) => {
        const resetTimes = options?.times ?? liveTimesRef.current;
        const prefillState = computeResetFormPrefills(parsedParams, options, resetTimes);
        const todayIso = toLocalIsoDate(new Date());
        setCalendarMonthAnchor(new Date(`${prefillState.slotDate || todayIso}T00:00:00`));
        setPharmacyId('');
        setRoleNeeded(prefillState.roleNeeded);
        setEmploymentType('LOCUM');
        setWorkloadTags([]);
        setSupportOnShift([]);
        setMustHave([]);
        setNiceToHave([]);
        setHideName(false);
        setSingleUserOnly(false);
        setVacancyCount('1');
        setHasTravel(false); setHasAccommodation(false); setIsUrgent(false); setFlexibleTiming(false);
        setInitialAudience('');
        setEscalationRegion('');
        setRateType('FLEXIBLE');
        manualRateEdits.current = { pharmacyId: '', fields: new Set() };
        setOwnerBonus('');
        setDescription('');
        setDescriptionTemplate(null);
        setDescriptionTemplateAutoAppliedKey(null);
        setDescriptionTemplateLoading(false);
        setDescriptionTemplateSaving(false);
        setDescriptionTemplateError('');
        setSlots(prefillState.slots);
        setSlotDate(prefillState.slotDate);
        setSelectedDates(prefillState.selectedDates);
        setSelectedDateTimes(prefillState.selectedDateTimes);
        setSlotStart(prefillState.slotStart);
        setSlotEnd(prefillState.slotEnd);
        setSlotRecurring(false);
        setSlotRecurringDays([]);
        setSlotRecurringEnd(toLocalIsoDate(new Date(Date.now() + 7 * 86400000)));
        setEscalationDates({});
        setEscalationPlan({ mode: 'off', everyHours: 24 });
        setToast('');
        setError('');
        // Reset new fields
        setSlotRateRows([]);
        setNotifyPharmacyStaff(false);
        setNotifyFavoriteStaff(false);
        setNotifyChainMembers(false);
        setPaymentPreference('ABN');
        setLocumSuperIncluded(true);
        setSuperPercent('');
        setRateWeekday('');
        setRateSaturday('');
        setRateSunday('');
        setRatePublicHoliday('');
        setRateEarlyMorning('');
        setRateLateNight('');
        setFtptPayMode('HOURLY');
        setMinHourly('');
        setMaxHourly('');
        setMinAnnual('');
        setMaxAnnual('');
        setSavingPharmacyRates(false);
        setDedicatedUserId(prefillState.dedicatedUserId);
        initialSlotsJsonRef.current = null;
        initialRatesJsonRef.current = null;
    }, [parsedParams]);

    // Reset escalation dates when the initial audience changes, mirroring web behaviour
    const hasInitialAudienceRun = React.useRef(false);
    const recoveryAudience = React.useRef<string | null>(null);
    useEffect(() => {
        // Skip the first run so preloaded escalation dates are kept when editing
        if (!hasInitialAudienceRun.current) {
            hasInitialAudienceRun.current = true;
            return;
        }
        if (recoveryAudience.current !== null) {
            const hydratedAudience = recoveryAudience.current;
            recoveryAudience.current = null;
            if (initialAudience === hydratedAudience) return;
        }
        setEscalationDates({});
    }, [initialAudience]);

    // Allowed visibility tiers per selected pharmacy (mirrors web logic)
    const allowedVis = useMemo<VisibilityTier[]>(() => {
        const p = pharmacies.find((x) => x.id === pharmacyId);
        if (!p) return [];

        // Prefer backend-provided tiers if present (matches web)
        const fromApi = (p.allowed_escalation_levels || p.allowedEscalationLevels) as VisibilityTier[] | undefined;
        if (fromApi && fromApi.length) {
            return fromApi as VisibilityTier[];
        }

        // Fallback heuristic (chain/org flags)
        const tiers: VisibilityTier[] = ['FULL_PART_TIME', 'LOCUM_CASUAL'];
        const hasChain = Boolean(p.has_chain ?? p.hasChain);
        const claimed = Boolean(p.claimed || p.organization_id || p.organizationId);
        if (hasChain) tiers.push('OWNER_CHAIN');
        if (regionalEscalationChoices(p).length) tiers.push('REGION');
        if (claimed) tiers.push('ORG_CHAIN');
        tiers.push('PLATFORM');
        return tiers;
    }, [pharmacyId, pharmacies]);
    const selectedPharmacy = useMemo(
        () => pharmacies.find((x) => x.id === pharmacyId),
        [pharmacyId, pharmacies]
    );
    const regionalChoices = regionalEscalationChoices(selectedPharmacy);
    const regionalChoiceKey = regionalChoices.join('|');
    useEffect(() => { setEscalationRegion(current => regionalChoices.includes(current) ? current : ''); }, [pharmacyId, regionalChoiceKey]);
    const pharmacyToday = () => pharmacyPostingDate(selectedPharmacy?.timezone, new Date(), selectedPharmacy?.state, selectedPharmacy?.postcode);
    const postingWindow = shiftPostingDateWindow(pharmacyToday());
    const getDefaultTimesForDate = useCallback(
        (date: string, fallback?: SlotTime) =>
            pharmacyHoursForDate(
                selectedPharmacy,
                date,
                fallback ?? { startTime: liveTimesRef.current.startTime, endTime: liveTimesRef.current.endTime }
            ),
        [selectedPharmacy]
    );
    const slotDateHours = useMemo(
        () => (slotDate ? getDefaultTimesForDate(slotDate) : null),
        [getDefaultTimesForDate, slotDate]
    );
    const closedSelectedDates = useMemo(
        () => selectedDates.map((date) => ({ date, hours: getDefaultTimesForDate(date) })).filter((item) => item.hours.closed),
        [getDefaultTimesForDate, selectedDates]
    );
    useEffect(() => {
        if (editingId || !selectedPharmacy || !slotDate || selectedDates.length > 0 || slots.length > 0) return;
        const hours = getDefaultTimesForDate(slotDate);
        setSlotStart(hours.startTime);
        setSlotEnd(hours.endTime);
    }, [editingId, getDefaultTimesForDate, selectedDates.length, selectedPharmacy, slotDate, slots.length]);

    useEffect(() => {
        if (!selectedPharmacy || editingId) return;
        const edits = manualRateEdits.current;
        if (edits.pharmacyId !== pharmacyId) {
            manualRateEdits.current = { pharmacyId, fields: new Set() };
        }
        const touched = manualRateEdits.current.fields;
        const normalize = (val: any) => (val === undefined || val === null || val === '' ? '' : String(val));
        const defaultRateType = (selectedPharmacy as any).default_rate_type || (selectedPharmacy as any).defaultRateType || 'FLEXIBLE';
        // A late refresh of the pharmacy's defaults may not overwrite rates
        // the manager has already changed in the active Post Shift form.
        if (!touched.has('rateType')) setRateType(defaultRateType);
        if (!touched.has('rateWeekday')) setRateWeekday(normalize((selectedPharmacy as any).rate_weekday ?? (selectedPharmacy as any).rateWeekday));
        if (!touched.has('rateSaturday')) setRateSaturday(normalize((selectedPharmacy as any).rate_saturday ?? (selectedPharmacy as any).rateSaturday));
        if (!touched.has('rateSunday')) setRateSunday(normalize((selectedPharmacy as any).rate_sunday ?? (selectedPharmacy as any).rateSunday));
        if (!touched.has('ratePublicHoliday')) setRatePublicHoliday(normalize((selectedPharmacy as any).rate_public_holiday ?? (selectedPharmacy as any).ratePublicHoliday));
        if (!touched.has('rateEarlyMorning')) setRateEarlyMorning(normalize((selectedPharmacy as any).rate_early_morning ?? (selectedPharmacy as any).rateEarlyMorning));
        if (!touched.has('rateLateNight')) setRateLateNight(normalize((selectedPharmacy as any).rate_late_night ?? (selectedPharmacy as any).rateLateNight));
    }, [selectedPharmacy, editingId, pharmacyId]);

    // New shifts start with the pharmacy's own software (one per category) as preferred experience, by registry ID.
    const softwareDefaults = React.useRef<string[]>([]);
    const recoverySoftwarePharmacy = React.useRef<number | null>(null);
    useEffect(() => {
        if (editingId || !selectedPharmacy || !roleNeeded) return;
        const next = pharmacySoftwareDefaults(skillsRegistry as any, roleNeeded as any, (selectedPharmacy as any).software || []);
        const previous = softwareDefaults.current;
        softwareDefaults.current = next;
        if (recoverySoftwarePharmacy.current === Number(pharmacyId)) {
            recoverySoftwarePharmacy.current = null;
            return;
        }
        recoverySoftwarePharmacy.current = null;
        setNiceToHave(current => mergeSoftwareDefaults(current, mustHave, previous, next));
    }, [selectedPharmacy, roleNeeded, editingId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Match the web Post Shift audience and one-time notification policy.
    const showNotifyPharmacyStaff = !isPrivateBooking && !editingId && ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'].includes(initialAudience);
    const showNotifyFavoriteStaff = !isPrivateBooking && !editingId && ['LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'].includes(initialAudience);
    const showNotifyChainMembers = !isPrivateBooking && !editingId && canNotifyShiftChainMembers(allowedVis, initialAudience);
    const escalationTierKey = allowedVis.join(',');
    useEffect(() => {
        if (escalationPlan.mode === 'auto' && !isPrivateBooking) {
            const dates = automaticShiftEscalationDates(allowedVis, initialAudience, escalationPlan.everyHours);
            setEscalationDates(Object.fromEntries(Object.entries(dates).map(([tier, value]) => [tier.toLowerCase(), value])) as VisibilityDates);
        }
    }, [escalationTierKey, initialAudience, escalationPlan.mode, escalationPlan.everyHours, isPrivateBooking]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!showNotifyPharmacyStaff) setNotifyPharmacyStaff(false);
        if (!showNotifyFavoriteStaff) setNotifyFavoriteStaff(false);
        if (!showNotifyChainMembers) setNotifyChainMembers(false);
    }, [showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers]);

    // Ensure initial audience stays within allowed tiers
    useEffect(() => {
        if (allowedVis.length && !allowedVis.includes(initialAudience as VisibilityTier)) {
            setInitialAudience(allowedVis[0]);
        }
    }, [allowedVis, initialAudience]);

    useEffect(() => {
        if (!allowedVis.length || !isPrivateBooking) return;
        if (allowedVis.includes('LOCUM_CASUAL')) {
            setInitialAudience('LOCUM_CASUAL');
        }
    }, [allowedVis, isPrivateBooking]);

    useEffect(() => {
        if (!canPostAnonymously) setHideName(false);
    }, [canPostAnonymously]);

    // When pharmacy changes, align initial audience to first allowed tier
    useEffect(() => {
        if (allowedVis.length) {
            setInitialAudience((prev) => {
                if (editingId && loadedVisibilityRef.current && allowedVis.includes(loadedVisibilityRef.current as VisibilityTier)) {
                    return loadedVisibilityRef.current;
                }
                return prev && allowedVis.includes(prev as VisibilityTier) ? prev : allowedVis[0];
            });
        }
    }, [allowedVis, pharmacyId, editingId]);

    const hydrateShift = useCallback((data: any, currentPharmacies: PharmacyOption[], gen: number, options?: { rateDefaults?: boolean }) => {
        if (gen !== loadGenRef.current) return;
        const pharmacyValue =
            data.pharmacy_detail?.id ??
            data.pharmacyDetail?.id ??
            data.pharmacy ??
            data.pharmacy_id ??
            '';
        const hydratedPharmacyId = typeof pharmacyValue === 'object' && pharmacyValue !== null
            ? Number((pharmacyValue as any).id)
            : Number(pharmacyValue);
        if (surface.persona === 'admin' && surface.scopedPharmacyId != null &&
            hydratedPharmacyId !== surface.scopedPharmacyId) {
            setLoadError({ kind: 'access', message: 'You do not have access to this shift.' });
            setError('You do not have access to this shift.');
            router.back();
            return;
        }
        const pharmacyDefaults = currentPharmacies.find((item: any) => Number(item.id) === Number(pharmacyValue));
        if (data.pharmacy_detail || data.pharmacyDetail) {
            const detail = data.pharmacy_detail ?? data.pharmacyDetail;
            setPharmacies((prev) => {
                const exists = prev.some((p) => p.id === detail.id);
                return exists ? prev : [...prev, detail];
            });
        }
        if (gen !== loadGenRef.current) return;
        setPharmacyId(pharmacyValue);
        if (editingId != null && Number(data.id) === editingId && data.roleChangeRequiresNewPost === true) {
            setLockedRoleScope(roleEditScope);
        } else {
            setLockedRoleScope(null);
        }
        setRoleNeeded(data.role_needed ?? data.roleNeeded ?? data.role ?? 'PHARMACIST');
        setEmploymentType(data.employment_type ?? data.employmentType ?? 'LOCUM');
        const vis = data.visibility ?? '';
        setInitialAudience(vis);
        loadedVisibilityRef.current = vis;
        setWorkloadTags(normalizeWorkloadTags(skillsRegistry as any, Array.isArray(data.workload_tags ?? data.workloadTags) ? (data.workload_tags ?? data.workloadTags) : []));
        setSupportOnShift(data.support_on_shift ?? data.supportOnShift ?? []);
        setDescription(data.description ?? '');
        setHideName(Boolean(data.post_anonymously ?? data.postAnonymously));
        setSingleUserOnly(Boolean(data.single_user_only ?? data.singleUserOnly));
        setHasTravel(Boolean(data.hasTravel ?? data.has_travel));
        setHasAccommodation(Boolean(data.hasAccommodation ?? data.has_accommodation));
        setIsUrgent(Boolean(data.isUrgent ?? data.is_urgent));
        setFlexibleTiming(Boolean(data.flexibleTiming ?? data.flexible_timing));
        setMustHave(normalizeShiftRequirements(skillsRegistry as any, Array.isArray(data.must_have ?? data.mustHave) ? (data.must_have ?? data.mustHave) : []));
        setNiceToHave(normalizeShiftRequirements(skillsRegistry as any, Array.isArray(data.nice_to_have ?? data.niceToHave) ? (data.nice_to_have ?? data.niceToHave) : []));
        const escalations =
            typeof (data.escalation_dates ?? data.escalationDates) === 'object' && (data.escalation_dates ?? data.escalationDates)
                ? (data.escalation_dates ?? data.escalationDates)
                : {
                    locum_casual: data.escalate_to_locum_casual ?? data.escalateToLocumCasual,
                    owner_chain: data.escalate_to_owner_chain ?? data.escalateToOwnerChain,
                    region: data.escalate_to_region ?? data.escalateToRegion,
                    org_chain: data.escalate_to_org_chain ?? data.escalateToOrgChain,
                    platform: data.escalate_to_platform ?? data.escalateToPlatform,
                };
        setEscalationRegion(data.escalation_region ?? data.escalationRegion ?? '');
        setEscalationDates(escalations);
        setEscalationPlan({ mode: Object.values(escalations).some(Boolean) ? 'custom' : 'off', everyHours: 24 });
        setDedicatedUserId(typeof data.dedicatedUser === 'number' ? data.dedicatedUser : typeof data.dedicated_user === 'number' ? data.dedicated_user : null);
        const initOwnerBonus = toRateInputString(getShiftPostingOwnerAdjustedRate(data));
        setOwnerBonus(initOwnerBonus);
        const rateTypeValue = data.rate_type ?? data.rateType;
        if (rateTypeValue === 'PHARMACIST_PROVIDED') {
            setRateType('PHARMACIST_PROVIDED');
        } else if (rateTypeValue === 'FIXED') {
            setRateType('FIXED');
        } else {
            setRateType('FLEXIBLE');
        }
        const rateDefaults = options?.rateDefaults === false ? undefined : pharmacyDefaults as any;
        const initWeekday = toRateInputString(firstPresent(data.rate_weekday, data.rateWeekday, rateDefaults?.rate_weekday, rateDefaults?.rateWeekday));
        setRateWeekday(initWeekday);
        const initSaturday = toRateInputString(firstPresent(data.rate_saturday, data.rateSaturday, rateDefaults?.rate_saturday, rateDefaults?.rate_saturday));
        setRateSaturday(initSaturday);
        const initSunday = toRateInputString(firstPresent(data.rate_sunday, data.rateSunday, rateDefaults?.rate_sunday, rateDefaults?.rateSunday));
        setRateSunday(initSunday);
        const initPublicHoliday = toRateInputString(firstPresent(data.rate_public_holiday, data.ratePublicHoliday, rateDefaults?.rate_public_holiday, rateDefaults?.ratePublicHoliday));
        setRatePublicHoliday(initPublicHoliday);
        const initEarlyMorning = toRateInputString(firstPresent(data.rate_early_morning, data.rateEarlyMorning, rateDefaults?.rate_early_morning, rateDefaults?.rateEarlyMorning));
        setRateEarlyMorning(initEarlyMorning);
        const initLateNight = toRateInputString(firstPresent(data.rate_late_night, data.rateLateNight, rateDefaults?.rate_late_night, rateDefaults?.rateLateNight));
        setRateLateNight(initLateNight);
        setPaymentPreference((data.payment_preference ?? data.paymentPreference ?? 'ABN') === 'TFN' ? 'TFN' : 'ABN');
        const detailSuper = data.super_percent ?? data.superPercent;
        if (detailSuper === null || detailSuper === undefined || detailSuper === '') {
            setLocumSuperIncluded(true);
            setSuperPercent('');
        } else {
            const superNumber = Number(detailSuper);
            setLocumSuperIncluded(superNumber > 0);
            setSuperPercent(String(detailSuper));
        }
        const parsedSlots = Array.isArray(data.slots)
            ? data.slots.map((s: any) => ({
                date: s.date ?? s.slot_date ?? s.shift_date ?? '',
                startTime: s.startTime ?? s.start_time ?? '',
                endTime: s.endTime ?? s.end_time ?? '',
                isRecurring: Boolean(s.is_recurring ?? s.isRecurring),
                recurringDays: Array.isArray(s.recurring_days ?? s.recurringDays) ? s.recurring_days ?? s.recurringDays : [],
                recurringEndDate: s.recurringEndDate ?? s.recurring_end_date ?? '',
            }))
            : [];
        if (gen !== loadGenRef.current) return;
        setSlots(parsedSlots);
        const expanded = expandShiftDraftSlots(parsedSlots);
        const rawSlots = Array.isArray(data.slots) ? data.slots : [];
        const initialSlotRateRows = expanded.map((s) => {
            const source = rawSlots[s.sourceIndex];
            const rate = toRateInputString(getSlotRateValue(source));
            return { rate, status: rate ? 'success' as const : 'idle' as const, dirty: Boolean(rate) };
        });
        setSlotRateRows(initialSlotRateRows);
        initialSlotsJsonRef.current = JSON.stringify(parsedSlots);
        initialRatesJsonRef.current = JSON.stringify({
            rateType: rateTypeValue || 'FLEXIBLE',
            rateWeekday: initWeekday,
            rateSaturday: initSaturday,
            rateSunday: initSunday,
            ratePublicHoliday: initPublicHoliday,
            rateEarlyMorning: initEarlyMorning,
            rateLateNight: initLateNight,
            ownerBonus: initOwnerBonus,
            slotRates: initialSlotRateRows.map((r) => r.rate),
        });
    }, [editingId, roleEditScope, router, surface.persona, surface.scopedPharmacyId]);

    const applyBookingPrefillFromParams = useCallback(() => {
        const plan = computePrefillPlan(appliedPrefillsRef.current, parsedParams, Boolean(editingId));
        appliedPrefillsRef.current = plan.nextApplied;

        if (plan.applyTimes) {
            if (parsedParams.hasStartTime) setSlotStart(parsedParams.startTime);
            if (parsedParams.hasEndTime) setSlotEnd(parsedParams.endTime);
        }

        if (plan.applyDates) {
            const uniqueDates = parsedParams.dates;
            const startParam = parsedParams.hasStartTime ? parsedParams.startTime : liveTimesRef.current.startTime;
            const endParam = parsedParams.hasEndTime ? parsedParams.endTime : liveTimesRef.current.endTime;
            setSlotDate(uniqueDates[0]);
            setCalendarMonthAnchor(new Date(`${uniqueDates[0]}T00:00:00`));
            setSelectedDates(uniqueDates);
            setSelectedDateTimes(
                uniqueDates.reduce<Record<string, { startTime: string; endTime: string }>>((acc, date) => {
                    acc[date] = { startTime: startParam, endTime: endParam };
                    return acc;
                }, {})
            );
            setSlots(
                uniqueDates.map((date) => ({
                    date,
                    startTime: startParam,
                    endTime: endParam,
                    isRecurring: false,
                    recurringDays: [],
                    recurringEndDate: '',
                }))
            );
            setActiveStep('details');
        }

        if (plan.applyRole && parsedParams.roleNeeded) {
            setRoleNeeded(parsedParams.roleNeeded);
        }
        if (plan.applyVisibility && parsedParams.visibility) {
            setInitialAudience(parsedParams.visibility);
        }
        if (plan.applyEmploymentType && parsedParams.employmentType) {
            setEmploymentType(parsedParams.employmentType);
        }
        if (plan.applyDedicatedUser && parsedParams.dedicatedUserId != null) {
            setDedicatedUserId(parsedParams.dedicatedUserId);
        }
    }, [editingId, parsedParams]);

    useEffect(() => {
        applyBookingPrefillFromParams();
    }, [applyBookingPrefillFromParams]);

    const runInitLoad = useCallback(async (preserveDraft = false) => {
        const gen = ++loadGenRef.current;
        const isCurrent = () => gen === loadGenRef.current && roleEditScopeRef.current === roleEditScope;
        setLoadError(null);
        setLoading(true);
        if (!preserveDraft) setLockedRoleScope(null);
        if (!editingId && !preserveDraft) {
            resetForm({ preservePrefills: true });
        }

        const result = await runPostShiftInitChain({
            isCurrent,
            loadPharmacies: async () => {
                const data = await fetchPharmaciesService({});
                const list = Array.isArray((data as any)?.results)
                    ? (data as any).results
                    : Array.isArray(data)
                        ? data
                        : [];
                return list as PharmacyOption[];
            },
            shouldLoadShift: Boolean(editingId),
            loadShift: editingId
                ? async () => {
                    return await fetchWorkerShiftDetailService(editingId);
                }
                : undefined,
        });

        if (!isCurrent() || result.status === 'aborted') {
            return;
        }

        if (result.status === 'pharmacies_failed') {
            setLoadError({ kind: 'pharmacies', message: 'Unable to load pharmacies' });
            setError('Unable to load pharmacies');
            setLoading(false);
            return;
        }

        const pharmacyList = result.pharmacies;
        setPharmacies(pharmacyList);
        setPharmaciesLoaded(true);

        if (result.status === 'shift_failed') {
            setLoadError({ kind: 'shift', message: 'Unable to load shift details' });
            setError('Unable to load shift details');
            setLoading(false);
            return;
        }

        if (result.status === 'pharmacies_loaded') {
            if (!editingId && user?.id != null) {
                try {
                    const store = mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user.id, 'shift.create');
                    const saved = await store.load();
                    if (gen !== loadGenRef.current) return;
                    const recovery = saved as typeof saved & { recovery?: boolean; pendingEdit?: Record<string, unknown> | null };
                    if (recovery?.recovery && recovery.resultId) {
                        const values = { ...recovery.exactPayload, ...recovery.pendingEdit };
                        const hydratedPharmacyId = Number(values.pharmacy ?? values.pharmacy_id);
                        manualRateEdits.current = { pharmacyId: hydratedPharmacyId, fields: new Set(['rateType', 'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning', 'rateLateNight']) };
                        recoverySoftwarePharmacy.current = hydratedPharmacyId;
                        recoveryAudience.current = String(values.visibility ?? '');
                        hydrateShift(values, pharmacyList, gen, { rateDefaults: false });
                        setFtptPayMode(values.min_annual_salary != null || values.max_annual_salary != null ? 'ANNUAL' : 'HOURLY');
                        setMinHourly(toRateInputString(values.min_hourly_rate));
                        setMaxHourly(toRateInputString(values.max_hourly_rate));
                        setMinAnnual(toRateInputString(values.min_annual_salary));
                        setMaxAnnual(toRateInputString(values.max_annual_salary));
                        setNotifyPharmacyStaff(Boolean(values.notify_pharmacy_staff));
                        setNotifyFavoriteStaff(Boolean(values.notify_favorite_staff));
                        setNotifyChainMembers(Boolean(values.notify_chain_members));
                        setToast('Your last shift was posted but your changes did not save. Post saves them to that shift; Post another discards them.');
                        setLoading(false);
                        return;
                    }
                } catch { /* Submission reports unreadable recovery state. */ }
            }
            const nextPharmacy = pickScopedPharmacyId({
                routePharmacyId,
                scopedPharmacyId: surface.scopedPharmacyId,
                pharmacies: pharmacyList,
            });
            setPharmacyId(current => preserveDraft
                ? pickRetryPostShiftPharmacyId(current, nextPharmacy, pharmacyList)
                : nextPharmacy);
            applyBookingPrefillFromParams();
            setLoading(false);
            return;
        }

        if (result.status === 'success' && result.shift) {
            hydrateShift(result.shift, pharmacyList, gen);
            setLoading(false);
        }
    }, [applyBookingPrefillFromParams, editingId, hydrateShift, resetForm, roleEditScope, routePharmacyId, surface.scopedPharmacyId, user?.id]);

    const currentInitScope = useMemo<PostShiftInitScope>(() => ({
        editingId,
        routePharmacyId,
        scopedPharmacyId: surface.scopedPharmacyId,
    }), [editingId, routePharmacyId, surface.scopedPharmacyId]);

    const prevInitScopeRef = React.useRef<PostShiftInitScope | null>(null);
    const prevRoleEditScopeRef = React.useRef<string | null>(null);

    useEffect(() => {
        if (prevRoleEditScopeRef.current !== roleEditScope || shouldTriggerPostShiftInit(prevInitScopeRef.current, currentInitScope)) {
            prevRoleEditScopeRef.current = roleEditScope;
            prevInitScopeRef.current = currentInitScope;
            void runInitLoad();
        }
    }, [currentInitScope, roleEditScope, runInitLoad]);

    const retryInitialLoad = useCallback(() => {
        // Retrying the same scope must not erase the user's unsaved form edits or replay URL prefills.
        prevInitScopeRef.current = currentInitScope;
        void runInitLoad(true);
    }, [currentInitScope, runInitLoad]);


    useFocusEffect(
        useCallback(() => {
            applyBookingPrefillFromParams();
        }, [applyBookingPrefillFromParams])
    );

    // Guard pharmacy/role writes from stale callbacks after scope switches.
    const templateScope = `${pharmacyId}:${roleNeeded}`;
    const templateScopeRef = React.useRef(templateScope);
    templateScopeRef.current = templateScope;
    const templateMutationGen = React.useRef(0);
    const rateMutationGen = React.useRef(0);
    useEffect(() => {
        templateMutationGen.current += 1;
        rateMutationGen.current += 1;
        setDescriptionTemplateSaving(false);
        setSavingPharmacyRates(false);
        return () => {
            templateMutationGen.current += 1;
            rateMutationGen.current += 1;
        };
    }, [templateScope]);

    // Do not refetch the role template on each description keystroke.
    // Read the newest user draft when an in-flight role-template request resolves.
    const latestDescriptionRef = React.useRef(description);
    latestDescriptionRef.current = description;
    const latestTemplateAppliedKeyRef = React.useRef(descriptionTemplateAutoAppliedKey);
    latestTemplateAppliedKeyRef.current = descriptionTemplateAutoAppliedKey;

    useEffect(() => {
        if (!pharmacyId || !roleNeeded) {
            setDescriptionTemplate(null);
            setDescriptionTemplateAutoAppliedKey(null);
            setDescriptionTemplateError('');
            return;
        }

        let cancelled = false;
        const templateKey = `${pharmacyId}:${roleNeeded}`;

        const loadDescriptionTemplate = async () => {
            // Never offer an old pharmacy/role template while the new scope loads.
            setDescriptionTemplate(null);
            setDescriptionTemplateError('');
            setDescriptionTemplateLoading(true);
            try {
                const data = await listShiftDescriptionTemplates(Number(pharmacyId), roleNeeded);
                if (cancelled) return;
                const list = data;
                const template = (list[0] ?? null) as ShiftDescriptionTemplate | null;
                setDescriptionTemplate(template);
                if (
                    template?.description &&
                    !editingId &&
                    !latestDescriptionRef.current.trim() &&
                    latestTemplateAppliedKeyRef.current !== templateKey
                ) {
                    setDescription(template.description);
                    setDescriptionTemplateAutoAppliedKey(templateKey);
                }
            } catch (failure: any) {
                if (!cancelled) {
                    setDescriptionTemplate(null);
                    setDescriptionTemplateError(failure?.message || 'Could not load the saved description.');
                }
            } finally {
                if (!cancelled) {
                    setDescriptionTemplateLoading(false);
                }
            }
        };

        loadDescriptionTemplate();

        return () => {
            cancelled = true;
        };
    }, [pharmacyId, roleNeeded, editingId, templateRetry]);

    const handleUseDescriptionTemplate = useCallback(() => {
        if (!descriptionTemplate?.description) return;
        setDescription(descriptionTemplate.description);
    }, [descriptionTemplate]);

    const handleSaveDescriptionTemplate = useCallback(async () => {
        if (!pharmacyId || !roleNeeded) {
            setToast('Select a pharmacy and role before saving a template');
            return;
        }
        if (!description.trim()) {
            setToast('Enter a description before saving it as a template');
            return;
        }
        if (descriptionTemplateSaving || descriptionTemplateLoading || descriptionTemplateError) return;
        const mutation = ++templateMutationGen.current;
        const scope = templateScope;
        const stillCurrent = () => mutation === templateMutationGen.current && templateScopeRef.current === scope;
        setDescriptionTemplateSaving(true);
        try {
            const data = await saveShiftDescriptionTemplate(Number(pharmacyId), roleNeeded, description);
            if (!stillCurrent()) return;
            setDescriptionTemplate(data as ShiftDescriptionTemplate);
            setDescriptionTemplateAutoAppliedKey(scope);
            setToast('Description template saved for this role');
        } catch {
            if (stillCurrent()) setToast('Unable to save description template');
        } finally {
            if (stillCurrent()) setDescriptionTemplateSaving(false);
        }
    }, [description, descriptionTemplateSaving, descriptionTemplateLoading, descriptionTemplateError, pharmacyId, roleNeeded, templateScope]);

    const handleDeleteDescriptionTemplate = useCallback(() => {
        if (!descriptionTemplate?.id || descriptionTemplateSaving) return;
        const selectedTemplateId = descriptionTemplate.id;
        const scope = templateScope;
        Alert.alert(
            'Delete saved description?',
            'This removes the reusable pharmacy-role template. Your current shift description will not be changed.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete template', style: 'destructive',
                    onPress: () => {
                        if (templateScopeRef.current !== scope) return;
                        const mutation = ++templateMutationGen.current;
                        const stillCurrent = () => mutation === templateMutationGen.current && templateScopeRef.current === scope;
                        setDescriptionTemplateSaving(true);
                        void deleteShiftDescriptionTemplate(selectedTemplateId)
                            .then(() => {
                                if (!stillCurrent()) return;
                                setDescriptionTemplate(current => current?.id === selectedTemplateId ? null : current);
                                setToast('Description template removed');
                            })
                            .catch(() => { if (stillCurrent()) setToast('Unable to delete description template'); })
                            .finally(() => { if (stillCurrent()) setDescriptionTemplateSaving(false); });
                    },
                },
            ],
        );
    }, [descriptionTemplate, descriptionTemplateSaving, templateScope]);

    const handleSavePharmacyRateDefaults = useCallback(async () => {
        if (!pharmacyId) {
            setToast('Select a pharmacy before updating default rates');
            return;
        }
        if (roleNeeded !== 'PHARMACIST' || rateType === 'PHARMACIST_PROVIDED') {
            setToast('Default pharmacy rates can only be updated from fixed or flexible pharmacist rates');
            return;
        }

        if (savingPharmacyRates) return;
        const mutation = ++rateMutationGen.current;
        const scope = templateScope;
        const stillCurrent = () => mutation === rateMutationGen.current && templateScopeRef.current === scope;
        setSavingPharmacyRates(true);
        try {
            const payload = {
                default_rate_type: rateType,
                rate_weekday: rateWeekday || null,
                rate_saturday: rateSaturday || null,
                rate_sunday: rateSunday || null,
                rate_public_holiday: ratePublicHoliday || null,
                rate_early_morning: rateEarlyMorning || null,
                rate_late_night: rateLateNight || null,
            };
            const data = await updatePharmacy(Number(pharmacyId), payload);
            if (!stillCurrent()) return;
            setPharmacies((current) =>
                current.map((pharmacy) =>
                    Number(pharmacy.id) === Number(pharmacyId)
                        ? ({ ...pharmacy, ...data } as PharmacyOption)
                        : pharmacy
                )
            );
            setToast('Pharmacy default rates updated');
        } catch {
            if (stillCurrent()) setToast('Unable to update pharmacy default rates');
        } finally {
            if (stillCurrent()) setSavingPharmacyRates(false);
        }
    }, [
        pharmacyId,
        rateEarlyMorning,
        rateLateNight,
        ratePublicHoliday,
        rateSaturday,
        rateSunday,
        rateType,
        rateWeekday,
        roleNeeded,
        savingPharmacyRates,
        templateScope,
    ]);

    const mergeSelectedDates = useCallback((incomingDates: string[]) => {
        // Today is read at call time: a wizard left open past midnight must not accept yesterday.
        const { valid, past, late } = splitPostableDates(incomingDates, pharmacyToday());
        if (!valid.length) {
            if (past.length || late.length) setError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
            return;
        }
        if (past.length || late.length) setToast(late.length ? 'Dates outside the six-month posting window were left out.' : 'Past dates were left out.');
        setSelectedDates((prev) => Array.from(new Set([...prev, ...valid])).sort());
        setSelectedDateTimes((prev) => {
            const next = { ...prev };
            valid.forEach((date) => {
                if (!next[date]) {
                    const hours = getDefaultTimesForDate(date);
                    next[date] = { startTime: hours.startTime, endTime: hours.endTime };
                }
            });
            return next;
        });
        const latest = valid[valid.length - 1];
        if (latest) {
            const latestHours = getDefaultTimesForDate(latest);
            setSlotDate(latest);
            setSlotStart(latestHours.startTime);
            setSlotEnd(latestHours.endTime);
        }
    }, [getDefaultTimesForDate, selectedPharmacy]);

    const selectedDateObjects = useMemo(
        () => selectedDates.map((d) => new Date(`${d}T00:00:00`)),
        [selectedDates]
    );
    const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates]);
    const slotDateSet = useMemo(() => new Set(slots.map((s) => s.date)), [slots]);
    const monthCalendarCells = useMemo(() => {
        const year = calendarMonthAnchor.getFullYear();
        const month = calendarMonthAnchor.getMonth();
        const first = new Date(year, month, 1);
        const leading = first.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
        for (let i = 0; i < leading; i += 1) {
            cells.push({ iso: `pad-prev-${i}`, day: 0, inMonth: false });
        }
        for (let day = 1; day <= daysInMonth; day += 1) {
            const iso = toLocalIsoDate(new Date(year, month, day));
            cells.push({ iso, day, inMonth: true });
        }
        while (cells.length % 7 !== 0) {
            cells.push({ iso: `pad-next-${cells.length}`, day: 0, inMonth: false });
        }
        return cells;
    }, [calendarMonthAnchor]);
    const monthLabel = useMemo(
        () => calendarMonthAnchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
        [calendarMonthAnchor]
    );

    const expandedSlots = useMemo(() => expandShiftDraftSlots(slots), [slots]);
    const previousRateOccurrences = React.useRef<typeof expandedSlots>([]);

    useEffect(() => {
        const previous = previousRateOccurrences.current;
        setSlotRateRows(rows => reconcileShiftDraftRateRows(previous, expandedSlots, rows, () => ({ rate: '', status: 'idle' as const })));
        previousRateOccurrences.current = expandedSlots;
    }, [expandedSlots]);

    useEffect(() => {
        const pharmacistProvided = roleNeeded === 'PHARMACIST' && rateType === 'PHARMACIST_PROVIDED';
        const shouldCalculate = isLocumLike && pharmacyId && roleNeeded && expandedSlots.length > 0 && !pharmacistProvided;

        if (!shouldCalculate) {
            setSlotRateRows((prev) =>
                expandedSlots.map((_, idx) => prev[idx] ?? { rate: '', status: 'idle' as const })
            );
            return;
        }

        let cancelled = false;
        setSlotRateRows((prev) =>
            expandedSlots.map((_, idx) => ({
                rate: prev[idx]?.rate ?? '',
                status: 'loading' as const,
                dirty: prev[idx]?.dirty,
            }))
        );

        const payload: any = {
            pharmacyId: Number(pharmacyId),
            role: roleNeeded,
            employmentType,
            slots: expandedSlots.map((slot) => ({
                date: slot.date,
                startTime: (slot.startTime || '').slice(0, 5),
                endTime: (slot.endTime || '').slice(0, 5),
            })),
        };
        if (roleNeeded === 'PHARMACIST') {
            payload.rateType = rateType || 'FLEXIBLE';
            payload.rateWeekday = rateWeekday || undefined;
            payload.rateSaturday = rateSaturday || undefined;
            payload.rateSunday = rateSunday || undefined;
            payload.ratePublicHoliday = ratePublicHoliday || undefined;
            payload.rateEarlyMorning = rateEarlyMorning || undefined;
            payload.rateLateNight = rateLateNight || undefined;
        }

        calculateShiftRates(payload)
            .then((resp) => {
                if (cancelled) return;
                const list: any[] = Array.isArray(resp) ? resp : [];
                setSlotRateRows((prev) =>
                    expandedSlots.map((_slot, idx) => {
                        const entry: any = list[idx] ?? {};
                        const prior = prev[idx] ?? {};
                        if (entry.error) return { ...prior, status: 'error' as const, error: String(entry.error) };
                        const rateVal = entry.rate ?? entry.rate_per_hour ?? entry.value;
                        const nextRate =
                            (prior.dirty || (editingId && Boolean(prior.rate))) && prior.rate !== undefined && prior.rate !== null && prior.rate !== ''
                                ? prior.rate
                                : rateVal != null
                                    ? String(rateVal)
                                    : '';
                        return { ...prior, rate: nextRate, status: 'success' as const, error: undefined };
                    })
                );
            })
            .catch(() => {
                if (cancelled) return;
                setSlotRateRows((prev) =>
                    expandedSlots.map((_slot, idx) => ({
                        ...(prev[idx] ?? { rate: '' }),
                        status: 'error' as const,
                        error: 'Unable to calculate rates',
                    }))
                );
            });

        return () => {
            cancelled = true;
        };
    }, [
        employmentType,
        expandedSlots,
        isLocumLike,
        pharmacyId,
        rateEarlyMorning,
        rateLateNight,
        ratePublicHoliday,
        rateSaturday,
        rateSunday,
        rateType,
        rateWeekday,
        roleNeeded,
    ]);

    const addSlotEntries = (
        entries: SlotEntry[],
        options?: { clearDates?: string[]; clearAllSelected?: boolean; resetRecurring?: boolean }
    ) => {
        const error = validateSlotEntries(entries, pharmacyToday());
        if (error) {
            setError(error);
            return false;
        }

        const existingKeys = new Set(slots.map((s) => `${s.date}-${s.startTime}-${s.endTime}-${s.isRecurring}-${s.recurringDays.join(',')}`));
        const filtered = entries.filter(
            (entry) => !existingKeys.has(`${entry.date}-${entry.startTime}-${entry.endTime}-${entry.isRecurring}-${entry.recurringDays.join(',')}`)
        );

        if (!filtered.length) {
            setError('Those dates are already in your list.');
            return false;
        }

        setSlots((prev) => [...prev, ...filtered]);
        setError('');
        setToast(`${filtered.length} date${filtered.length > 1 ? 's' : ''} added.`);

        if (options?.clearAllSelected) {
            setSelectedDates([]);
            setSelectedDateTimes({});
        } else if (options?.clearDates?.length) {
            setSelectedDates((prev) => prev.filter((date) => !options.clearDates?.includes(date)));
            setSelectedDateTimes((prev) => {
                const next = { ...prev };
                options.clearDates?.forEach((date) => {
                    delete next[date];
                });
                return next;
            });
        }

        if (options?.resetRecurring) {
            setSlotRecurring(false);
            setSlotRecurringDays([]);
            setSlotRecurringEnd(toLocalIsoDate(new Date(Date.now() + 7 * 86400000)));
        }

        return true;
    };

    const addManualSlot = () => {
        return addSlotEntries([{
            date: slotDate,
            startTime: slotStart,
            endTime: slotEnd,
            isRecurring: slotRecurring,
            recurringDays: slotRecurring ? slotRecurringDays : [],
            recurringEndDate: slotRecurring ? slotRecurringEnd : '',
        }], { resetRecurring: true });
    };

    const addSelectedDateSlot = (date: string) => {
        return addSlotEntries([{
            date,
            ...(selectedDateTimes[date] || { startTime: slotStart, endTime: slotEnd }),
            isRecurring: false,
            recurringDays: [],
            recurringEndDate: '',
        }], { clearDates: [date] });
    };

    const addAllSelectedSlots = () => {
        if (!selectedDates.length) {
            setError('Select at least one date from the calendar.');
            return false;
        }
        const { valid, past, late } = splitPostableDates(selectedDates, pharmacyToday());
        if (!valid.length) {
            setError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
            return false;
        }
        const added = addSlotEntries(
            valid.map((date) => ({
                date,
                ...(selectedDateTimes[date] || { startTime: slotStart, endTime: slotEnd }),
                isRecurring: false,
                recurringDays: [],
                recurringEndDate: '',
            })),
            { clearAllSelected: true }
        );
        if (added && (past.length || late.length)) setToast('Past dates were left out.');
        return added;
    };

    const removeSlot = (index: number) => setSlots((prev) => prev.filter((_, i) => i !== index));
    const editSlot = (index: number) => {
        const slot = slots[index];
        if (!slot) return;

        setSlotDate(slot.date);
        setSlotStart(slot.startTime);
        setSlotEnd(slot.endTime);
        setSlotRecurring(slot.isRecurring);
        setSlotRecurringDays(slot.recurringDays || []);
        setSlotRecurringEnd(slot.recurringEndDate || toLocalIsoDate(new Date(Date.now() + 7 * 86400000)));
        setSelectedDates((prev) => (prev.includes(slot.date) ? prev : [...prev, slot.date].sort()));
        setSelectedDateTimes((prev) => ({
            ...prev,
            [slot.date]: { startTime: slot.startTime, endTime: slot.endTime },
        }));
        setCalendarMonthAnchor(new Date(`${slot.date}T00:00:00`));
        setSlots((prev) => prev.filter((_, i) => i !== index));
    };
    const toggleRecurringDay = (day: number) => setSlotRecurringDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
    const setEscalation = (key: keyof VisibilityDates, value: string) => setEscalationDates((prev) => ({ ...prev, [key]: value }));
    const handleSlotRateChange = (index: number, value: string) => {
        setSlotRateRows((rows) =>
            rows.map((row, idx) =>
                idx === index ? { ...row, rate: value, status: 'success', error: undefined, dirty: true } : row
            )
        );
    };

    const areSlotsModified = () => {
        if (!editingId || initialSlotsJsonRef.current === null) return true;
        return JSON.stringify(slots) !== initialSlotsJsonRef.current;
    };
    const areRatesModified = () => {
        if (!editingId || initialRatesJsonRef.current === null) return true;
        const { slotRates: initialSlotRates, ...initialRates } = JSON.parse(initialRatesJsonRef.current);
        const currentRatesJson = JSON.stringify({
            rateType,
            rateWeekday,
            rateSaturday,
            rateSunday,
            ratePublicHoliday,
            rateEarlyMorning,
            rateLateNight,
            ownerBonus,
        });
        return currentRatesJson !== JSON.stringify(initialRates) || haveShiftPostingSlotRatesChanged(initialSlotRates, slotRateRows);
    };

    // No dialog Save: posting validates and navigates on its own, so the prompt offers Keep editing / Discard only.
    const draftSnapshot = {
        pharmacyId, roleNeeded, employmentType, workloadTags, supportOnShift, mustHave, niceToHave, hasTravel, hasAccommodation,
        isUrgent, flexibleTiming, singleUserOnly, hideName, initialAudience, rateType, ownerBonus, slots, selectedDates,
        selectedDateTimes, slotStart, slotEnd, slotRecurring, slotRecurringDays, slotRecurringEnd, escalationRegion, escalationDates, escalationPlan, vacancyCount,
        description, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, paymentPreference, locumSuperIncluded,
        superPercent, rateWeekday, rateSaturday, rateSunday, ratePublicHoliday, rateEarlyMorning, rateLateNight, ftptPayMode,
        minHourly, maxHourly, minAnnual, maxAnnual, dedicatedUserId,
        // Server-calculated slot rates are not edits; only rates the user typed count.
        slotRates: slotRateRows.map((row) => (row.dirty ? row.rate : '')),
    };
    const draftSnapshotRef = React.useRef('');
    draftSnapshotRef.current = JSON.stringify(draftSnapshot);
    const unsaved = useUnsavedChangesGuard(draftSnapshot, { saving: loading });
    // Loads, prefills and pharmacy defaults fill the form in a cascade of effects; until the user's first edit after
    // loading, the baseline follows them, so only the user's own edits make the draft dirty.
    const touchedRef = React.useRef(false);
    // Never during a save: markClean there is the save's success signal and would release the leave lock early.
    useEffect(() => {
        if (!touchedRef.current && !loading) unsaved.markClean(draftSnapshot);
    });
    // While hydrating the form takes no input, so an edit can never be absorbed into the baseline.
    const hydrating = !loadError && (!pharmaciesLoaded || (Boolean(editingId) && initialSlotsJsonRef.current === null));
    const markTouched = () => {
        if (!hydrating) touchedRef.current = true;
    };
    // Wraps a data-change handler handed to a step so the user's edit freezes the baseline (UI-only setters stay unwrapped).
    const edited = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => {
        markTouched();
        return fn(...args);
    };
    const editedRate = <T,>(field: string, setter: React.Dispatch<React.SetStateAction<T>>) => (next: React.SetStateAction<T>) => {
        if (manualRateEdits.current.pharmacyId !== pharmacyId) {
            manualRateEdits.current = { pharmacyId, fields: new Set() };
        }
        manualRateEdits.current.fields.add(field);
        markTouched();
        setter(next);
    };

    const postingDraft = (): ShiftPostingDraft => ({ pharmacyId, roleNeeded, employmentType, description, vacancyCount, workloadTags, supportOnShift, mustHave, niceToHave, dedicatedUserId, singleUserOnly, rateType, ownerBonus, paymentPreference, locumSuperIncluded, rateWeekday, rateSaturday, rateSunday, ratePublicHoliday, rateEarlyMorning, rateLateNight, ftptPayMode, minHourly, maxHourly, minAnnual, maxAnnual, superPercent, slots, expandedSlots, slotRateRows, canPostAnonymously, showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, hasTravel, hasAccommodation, isUrgent, flexibleTiming, visibility: initialAudience, escalationRegion, editingShiftId: editingId, postAnonymously: hideName, escalationDates: { LOCUM_CASUAL: escalationDates.locum_casual, OWNER_CHAIN: escalationDates.owner_chain, REGION: escalationDates.region, ORG_CHAIN: escalationDates.org_chain, PLATFORM: escalationDates.platform }, slotsModified: areSlotsModified(), ratesModified: areRatesModified() });
    const purchaseDraftRef=React.useRef<PrivatePostingDraft|null>(null);
    const purchaseDraftScope=`${user?.id}:${surface.scopeKey}:${pharmacyId}`;
    const purchaseDraftScopeRef=React.useRef(purchaseDraftScope);
    if(purchaseDraftScopeRef.current!==purchaseDraftScope){purchaseDraftRef.current=null;purchaseDraftScopeRef.current=purchaseDraftScope;}
    const formSignature=postingPurchaseDraftSignature(buildPostingPurchasePayload(postingDraft()));
    const isNewFtpt=!editingId&&['FULL_TIME','PART_TIME'].includes(employmentType);
    const postingSurface=surface.persona&&['owner','organization','admin'].includes(surface.persona)?surface.persona as PostingPurchaseSurface:null;
    const purchaseRecovery=usePostingPurchase({userId:user?.id,pharmacyId,surface:postingSurface,enabled:!editingId&&hasAccess&&!hydrating,
      applicable:isNewFtpt,params,scopeKey:surface.scopeKey,formSignature,onDraftSaved:row=>{purchaseDraftRef.current=row;}});
    const reviewPurchase=async()=>{
        const validation=validateShiftPostingDraft(postingDraft());if(validation){setError(validation);return;}
        const controller=purchaseRecovery.controller;if(!controller){setError('Choose an authorized pharmacy workspace before reviewing this posting purchase.');return;}
        const scope=postingScopeRef.current;
        try {
            const legacy=user?.id!=null?await mobilePendingIntentStore(getApiConfig().baseURL,user.id,'shift.create').load():null;
            if(postingScopeRef.current!==scope||!controller.canAct())return;
            if(legacy&&!(legacy as typeof legacy & {rejected?:boolean}).rejected){setError('Recover the earlier shift request before reviewing a new posting purchase.');return;}
            await controller.review(postingDraft(),buildPostingPurchasePayload(postingDraft()),formSignature,purchaseDraftRef.current);
        } catch(cause) {
            if(postingScopeRef.current===scope&&controller.canAct())setError(cause instanceof Error?cause.message:'The saved shift request could not be checked. Keep your form and try again.');
        }
    };
    const startNewPurchasePosting=async()=>{
      const selected=purchaseRecovery.view.purchase,controller=purchaseRecovery.controller;
      if(!selected||!controller)return;
      if(await controller.startAnother(postingPurchaseSelection(selected))){
        purchaseDraftRef.current=null;resetForm();recoveredShiftRef.current=null;postSuccessDestinationRef.current=null;setError('');setToast('');
        router.setParams({posting_purchase_id:undefined,posting_checkout:undefined});
      }
    };

    const restoreSavedDraft = async (row: PrivatePostingDraft) => {
        if (row.pharmacy_id !== pharmacyId || editingId || user?.id == null) return;
        const scope = postingScopeRef.current;
        const store = mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user?.id, 'shift.create');
        const intent = await store.load();
        if (postingScopeRef.current !== scope) return;
        if (intent && !(intent as typeof intent & { rejected?: boolean }).rejected) {
            throw new Error('Recover your previous post before loading another draft. Your current form has been kept.');
        }
        purchaseDraftRef.current=row;
        touchedRef.current = true;
        manualRateEdits.current = { pharmacyId, fields: new Set(['rateType', 'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning', 'rateLateNight']) };
        recoverySoftwarePharmacy.current = Number(pharmacyId);
        recoveryAudience.current = row.payload.visibility || '';
        setDescriptionTemplateAutoAppliedKey(`${pharmacyId}:${row.payload.roleNeeded}`);
        latestTemplateAppliedKeyRef.current = `${pharmacyId}:${row.payload.roleNeeded}`;
        previousRateOccurrences.current = expandShiftDraftSlots(row.payload.slots || []);
        restorePrivatePostingDraft(row.payload, {
            roleNeeded: setRoleNeeded, employmentType: setEmploymentType, description: setDescription, vacancyCount: setVacancyCount,
            workloadTags: setWorkloadTags, supportOnShift: setSupportOnShift, mustHave: setMustHave, niceToHave: setNiceToHave,
            dedicatedUserId: setDedicatedUserId, singleUserOnly: setSingleUserOnly, rateType: setRateType, ownerBonus: setOwnerBonus,
            paymentPreference: setPaymentPreference, locumSuperIncluded: setLocumSuperIncluded,
            rateWeekday: setRateWeekday, rateSaturday: setRateSaturday, rateSunday: setRateSunday,
            ratePublicHoliday: setRatePublicHoliday, rateEarlyMorning: setRateEarlyMorning, rateLateNight: setRateLateNight,
            ftptPayMode: setFtptPayMode, minHourly: setMinHourly, maxHourly: setMaxHourly,
            minAnnual: setMinAnnual, maxAnnual: setMaxAnnual, superPercent: setSuperPercent, slots: setSlots,
            slotRateRows: rows => setSlotRateRows(rows.map((item: { rate: string; dirty?: boolean }) => ({ rate: item.rate, dirty: Boolean(item.dirty), status: 'idle' as const }))),
            notifyPharmacyStaff: setNotifyPharmacyStaff, notifyFavoriteStaff: setNotifyFavoriteStaff, notifyChainMembers: setNotifyChainMembers,
            hasTravel: setHasTravel, hasAccommodation: setHasAccommodation, isUrgent: setIsUrgent,
            flexibleTiming: setFlexibleTiming, visibility: setInitialAudience, escalationRegion: setEscalationRegion, postAnonymously: setHideName,
        });
        const dates = row.payload.escalationDates || {};
        setEscalationDates({ locum_casual: dates.LOCUM_CASUAL || '', owner_chain: dates.OWNER_CHAIN || '', region: dates.REGION || '', org_chain: dates.ORG_CHAIN || '', platform: dates.PLATFORM || '' });
        setEscalationPlan({ mode: Object.values(dates).some(Boolean) ? 'custom' : 'off', everyHours: 24 });
        setActiveStep('details');
    };

    const recoveredShiftRef = React.useRef<{ id: number; scope: string; payload: Record<string, unknown> } | null>(null);
    if (recoveredShiftRef.current?.scope !== postingScopeRef.current) recoveredShiftRef.current = null;

    const anotherPost = async () => {
        if(purchaseRecovery.view.hasRecovery||purchaseRecovery.locator.kind!=='none') {setError('Review the saved posting purchase before starting another post.');return;}
        if (user?.id == null) return;
        const store = mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user?.id, 'shift.create');
        const actionScope = postingScopeRef.current;
        let intent;
        try { intent = await store.load(); } catch {
            if (postingScopeRef.current !== actionScope) return;
            Alert.alert('Review your shifts', 'Review your posted shifts first, then confirm to clear the unreadable saved request.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Confirm', onPress: () => { if (postingScopeRef.current === actionScope) void store.recoverCorruptAfterReview().then(() => { if (postingScopeRef.current === actionScope) setError(''); }).catch(() => { if (postingScopeRef.current === actionScope) setError('Unable to clear the saved request.'); }); } },
            ]);
            return;
        }
        if (intent && !intent.resultId && !(intent as typeof intent & { rejected?: boolean }).rejected) { setError('Recover the previous shift before posting another.'); return; }
        if (intent?.resultId && (intent as typeof intent & { recovery?: boolean }).recovery) {
            Alert.alert('Discard unsaved changes?', 'The shift was posted, but your changes were not saved.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: () => { if (postingScopeRef.current === actionScope) void store.clear(intent.key).then(() => { if (postingScopeRef.current === actionScope) { resetForm(); recoveredShiftRef.current = null; postSuccessDestinationRef.current = null; setError(''); setToast(''); } }).catch(() => { if (postingScopeRef.current === actionScope) setError('Unable to clear the saved request.'); }); } },
            ]);
            return;
        }
        if (intent) await store.clear(intent.key);
        resetForm();
        recoveredShiftRef.current = null;
        postSuccessDestinationRef.current = null;
        setToast('');
    };

    const handleSubmit = async () => {
        const callbackScope = `${surface.scopeKey}:${editingId ?? 'new'}`;
        if (postingScopeRef.current !== callbackScope) return;
        // State alone cannot prevent two taps before React renders the loading flag.
        // A second create POST may publish a duplicate shift, so lock synchronously.
        if (postingBusyRef.current || postSuccessDestinationRef.current || !hasAccess || hydrating || purchaseRecovery.view.busy) return;
        if(!editingId&&(purchaseRecovery.view.hasRecovery||purchaseRecovery.locator.kind!=='none')) {await purchaseRecovery.controller?.refresh();return;}
        setError('');
        const scope = postingScopeRef.current;
        const stillCurrent = () => scope === postingScopeRef.current;
        postingBusyRef.current = true;
        setLoading(true);
        try {
            const draft = postingDraft();
            const store = !editingId && user?.id != null
                ? mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user.id, 'shift.create') : null;
            let pending = store ? await store.load() : null;
            if (!stillCurrent()) return;
            const recovery = pending as (typeof pending & { recovery?: boolean; pendingEdit?: Record<string, unknown> | null });
            if (pending?.resultId && store && !recovery?.recovery) {
                await store.clear(pending.key);
                if (!stillCurrent()) return;
                pending = null;
            }
            if (recovery?.recovery && recovery.resultId && recovery.pendingEdit && store) {
                const validation = validateShiftPostingDraft(draft);
                if (validation) { setError(validation); return; }
                const edit = buildShiftPostingPayload({ ...draft, editingShiftId: recovery.resultId, slotsModified: true, ratesModified: true });
                const currentChanges = Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(recovery.exactPayload[key])));
                const changes = { ...currentChanges };
                for (const key of Object.keys(recovery.pendingEdit)) {
                    if (key in edit) changes[key] = edit[key];
                }
                const submittedSnapshot = draftSnapshotRef.current;
                await store.saveRecovery(recovery.key, recovery.resultId, changes);
                if (!stillCurrent()) return;
                recoveredShiftRef.current = { id: recovery.resultId, scope, payload: recovery.exactPayload };
                try { if (Object.keys(changes).length) await updateOwnerShiftService(recovery.resultId, changes); }
                catch (error) { if (stillCurrent() && isTerminalIntentError?.(error)) await store.clear(recovery.key); throw error; }
                if (!stillCurrent()) return;
                await store.clear(recovery.key);
                if (!stillCurrent()) return;
                recoveredShiftRef.current = { id: recovery.resultId, scope, payload: { ...recovery.exactPayload, ...changes } };
                setToast('Shift updated successfully!');
                if (submittedSnapshot === draftSnapshotRef.current) unsaved.markClean();
                return;
            }
            if ((pending as typeof pending & { rejected?: boolean })?.rejected) { setError('Start another post before submitting again.'); return; }
            if (!pending || pending.resultId) {
                const validation = validateShiftPostingDraft(draft);
                if (validation) { setError(validation); return; }
                const { past, late } = splitPostableDates(draft.slots.flatMap(slot =>
                    [slot.date, ...(slot.isRecurring ? [slot.recurringEndDate || ''] : [])]), pharmacyToday());
                if (!editingId && (past.length || late.length)) {
                    setError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
                    return;
                }
            }
            const payload = buildShiftPostingPayload(draft);
            if(isNewFtpt&&!pending&&!recoveredShiftRef.current){
                const controller=purchaseRecovery.controller;if(!controller){setError('Choose an authorized pharmacy workspace before continuing.');return;}
                const legacy=await controller.allowLegacy(buildPostingPurchasePayload(postingDraft()));
                if(!stillCurrent()||!controller.canAct())return;
                if(!legacy){
                    if(controller.getState().capability==='enabled'&&!controller.getState().error)await controller.review(draft,buildPostingPurchasePayload(draft),formSignature,purchaseDraftRef.current);
                    return;
                }
            }
            if (recoveredShiftRef.current) {
                const recovered = recoveredShiftRef.current;
                const edit = buildShiftPostingPayload({ ...draft, editingShiftId: recovered.id, slotsModified: true, ratesModified: true });
                const changes = Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(recovered.payload[key])));
                if (pending && store) await store.saveRecovery(pending.key, recovered.id, changes);
                if (!stillCurrent()) return;
                try { if (Object.keys(changes).length) await updateOwnerShiftService(recovered.id, changes); }
                catch (error) { if (pending && store && stillCurrent() && isTerminalIntentError?.(error)) await store.clear(pending.key); throw error; }
                if (!stillCurrent()) return;
                if (pending && store) await store.clear(pending.key);
                if (!stillCurrent()) return;
                recovered.payload = payload;
                setToast('Shift updated successfully!');
            } else if (editingId) {
                await updateOwnerShiftService(editingId, payload);
                if (!stillCurrent()) return;
                setToast('Shift updated successfully!');
            } else {
                if (user?.id == null) throw new Error('Sign in to post a shift.');
                if (!store) throw new Error('Sign in to post a shift.');
                const intent = pending ?? await store.acquire(payload as Record<string, unknown>);
                if (!stillCurrent()) return;
                let resultId = intent.resultId;
                if (!resultId) {
                    let result;
                    try { result = await createOwnerShiftService(intent.exactPayload, intent.key); }
                    catch (error) { if (stillCurrent() && isTerminalIntentError?.(error)) await store.reject(intent.key); throw error; }
                    if (!stillCurrent()) return;
                    if (pending) {
                        const validation = validateShiftPostingDraft(draft);
                        const edit = validation ? null : buildShiftPostingPayload({ ...draft, editingShiftId: result.id, slotsModified: true, ratesModified: true });
                        const changes = edit && Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(intent.exactPayload[key])));
                        await store.saveRecovery(intent.key, result.id, changes);
                    } else await store.settle(intent.key, result.id);
                    resultId = result.id;
                }
                if (!stillCurrent()) return;
                if (pending) {
                    recoveredShiftRef.current = { id: resultId, scope, payload: intent.exactPayload };
                    const validation = validateShiftPostingDraft(draft);
                    if (validation) { setError(validation); return; }
                    const edit = buildShiftPostingPayload({ ...draft, editingShiftId: resultId, slotsModified: true, ratesModified: true });
                    const changes = Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(intent.exactPayload[key])));
                    await store.saveRecovery(intent.key, resultId, changes);
                    if (!stillCurrent()) return;
                    try { if (Object.keys(changes).length) await updateOwnerShiftService(resultId, changes); }
                    catch (error) { if (stillCurrent() && isTerminalIntentError?.(error)) await store.clear(intent.key); throw error; }
                    if (!stillCurrent()) return;
                    recoveredShiftRef.current.payload = payload;
                }
                await store.clear(intent.key);
                if (!stillCurrent()) return;
                setToast('Shift posted successfully!');
                // A successful new post starts a fresh form without inventing a backend draft state.
                touchedRef.current = false;
            }
            unsaved.markClean();
            postSuccessDestinationRef.current = surface.persona
                ? shiftRoute(surface.persona, { section: 'active' })
                : null;
            // Do not replace here: it unmounts the Snackbar before it is visible.
        } catch (e: any) {
            if (stillCurrent()) {
                setError(e instanceof ApiError ? e.message : (e?.response?.data?.detail || 'Unable to save shift'));
            }
        } finally {
            postingBusyRef.current = false;
            if (stillCurrent()) setLoading(false);
        }
    };

    const dismissToast = () => {
        const destination = postSuccessDestinationRef.current;
        postSuccessDestinationRef.current = null;
        setToast('');
        if (destination) router.replace(destination as any);
    };
    const showingPostSuccess = toast === 'Shift posted successfully!' || toast === 'Shift updated successfully!';

    const chipStyle = (selected: boolean) => [styles.chip, selected ? styles.chipSelected : styles.chipUnselected];
    const chipTextStyle = (selected: boolean) => (selected ? styles.chipTextSelected : styles.chipText);

    const renderStep = (step: StepKey) => {
        switch (step) {
            case 'details':
                return (
                    <PostShiftDetailsStep
                        hasTravel={hasTravel} setHasTravel={edited(setHasTravel)} hasAccommodation={hasAccommodation} setHasAccommodation={edited(setHasAccommodation)} isUrgent={isUrgent} setIsUrgent={edited(setIsUrgent)}
                        pharmacyMenuVisible={pharmacyMenuVisible}
                        setPharmacyMenuVisible={setPharmacyMenuVisible}
                        pharmacies={pharmacies}
                        pharmacyId={pharmacyId}
                        setPharmacyId={edited(setPharmacyId)}
                        roleNeeded={roleNeeded}
                        setRoleNeeded={edited(setRoleNeeded)}
                        roleLocked={roleLocked}
                        employmentType={employmentType}
                        setEmploymentType={edited(setEmploymentType)}
                        getEmploymentLabel={getEmploymentLabel}
                        descriptionTemplateLoading={descriptionTemplateLoading}
                        descriptionTemplateError={descriptionTemplateError}
                        retryDescriptionTemplate={() => setTemplateRetry(current => current + 1)}
                        descriptionTemplate={descriptionTemplate}
                        descriptionTemplateSaving={descriptionTemplateSaving}
                        handleUseDescriptionTemplate={edited(handleUseDescriptionTemplate)}
                        handleSaveDescriptionTemplate={handleSaveDescriptionTemplate}
                        handleDeleteDescriptionTemplate={handleDeleteDescriptionTemplate}
                        description={description}
                        setDescription={edited(setDescription)}
                        workloadTags={workloadTags}
                        setWorkloadTags={edited(setWorkloadTags)}
            supportOnShift={supportOnShift}
            setSupportOnShift={edited(setSupportOnShift)}
                    />
                );
            case 'skills':
                return (
                    <PostShiftSkillsStep
                        pharmacySoftware={pharmacySoftwareDefaults(skillsRegistry as any, roleNeeded as any, (selectedPharmacy as any)?.software || [])}
                        roleNeeded={roleNeeded}
                        mustHave={mustHave}
                        setMustHave={edited(setMustHave)}
                        niceToHave={niceToHave}
                        setNiceToHave={edited(setNiceToHave)}
                    />
                );
            case 'visibility':
                return (
                    <PostShiftVisibilityStep
                        isEmbedded={isPrivateBooking}
                        escalationPlan={escalationPlan}
                        setEscalationPlan={edited(setEscalationPlan)}
                        canPostAnonymously={canPostAnonymously}
                        hideName={hideName}
                        setHideName={edited(setHideName)}
                        allowedVis={allowedVis}
                        regionalChoices={regionalChoices} escalationRegion={escalationRegion} setEscalationRegion={edited(setEscalationRegion)}
                        proprietorMessage={pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, initialAudience)}
                        initialAudience={initialAudience}
                        setInitialAudience={edited(setInitialAudience)}
                        notifyPharmacyStaff={notifyPharmacyStaff}
                        showNotifyPharmacyStaff={showNotifyPharmacyStaff}
                        setNotifyPharmacyStaff={edited(setNotifyPharmacyStaff)}
                        notifyFavoriteStaff={notifyFavoriteStaff}
                        showNotifyFavoriteStaff={showNotifyFavoriteStaff}
                        setNotifyFavoriteStaff={edited(setNotifyFavoriteStaff)}
                        notifyChainMembers={notifyChainMembers}
                        showNotifyChainMembers={showNotifyChainMembers}
                        setNotifyChainMembers={edited(setNotifyChainMembers)}
                        escalationDates={escalationDates}
                        setEscalationDates={edited(setEscalationDates)}
                        setEscalationPicker={setEscalationPicker}
                        setEscalationTimePicker={setEscalationTimePicker}
                    />
                );
            case 'timetable':
                return (
                    <PostShiftTimetableStep
                        flexibleTiming={flexibleTiming} setFlexibleTiming={edited(setFlexibleTiming)}
                        selectedDates={selectedDates}
                        setSelectedDates={edited(setSelectedDates)}
                        slotDate={slotDate}
                        setSlotDate={edited(setSlotDate)}
                        slotStart={slotStart}
                        setSlotStart={edited(setSlotStart)}
                        slotEnd={slotEnd}
                        setSlotEnd={edited(setSlotEnd)}
                        setSlotDatePickerOpen={setSlotDatePickerOpen}
                        slotDateHours={slotDateHours}
                        postingWindow={postingWindow}
                        calendarMonthAnchor={calendarMonthAnchor}
                        setCalendarMonthAnchor={setCalendarMonthAnchor}
                        monthLabel={monthLabel}
                        monthCalendarCells={monthCalendarCells}
                        selectedDateSet={selectedDateSet}
                        slotDateSet={slotDateSet}
                        getDefaultTimesForDate={getDefaultTimesForDate}
                        selectedDateTimes={selectedDateTimes}
                        setSelectedDateTimes={edited(setSelectedDateTimes)}
                        slotRecurring={slotRecurring}
                        setSlotRecurring={edited(setSlotRecurring)}
                        slotRecurringDays={slotRecurringDays}
                        toggleRecurringDay={edited(toggleRecurringDay)}
                        slotRecurringEnd={slotRecurringEnd}
                        setRecurringEndPickerOpen={setRecurringEndPickerOpen}
                        singleUserOnly={singleUserOnly}
                        setSingleUserOnly={edited(setSingleUserOnly)}
                        closedSelectedDates={closedSelectedDates}
                        addAllSelectedSlots={edited(addAllSelectedSlots)}
                        addSelectedDateSlot={edited(addSelectedDateSlot)}
                        slots={slots}
                        addManualSlot={edited(addManualSlot)}
                        editSlot={edited(editSlot)}
                        removeSlot={edited(removeSlot)}
                    />
                );
            case 'payrate':
                return (
                    <PostShiftPayRateStep
                        employmentType={employmentType}
                        isLocumLike={isLocumLike}
                        roleNeeded={roleNeeded}
                        ftptPayMode={ftptPayMode}
                        setFtptPayMode={edited(setFtptPayMode)}
                        minHourly={minHourly}
                        setMinHourly={edited(setMinHourly)}
                        maxHourly={maxHourly}
                        setMaxHourly={edited(setMaxHourly)}
                        minAnnual={minAnnual}
                        setMinAnnual={edited(setMinAnnual)}
                        maxAnnual={maxAnnual}
                        setMaxAnnual={edited(setMaxAnnual)}
                        superPercent={superPercent}
                        setSuperPercent={edited(setSuperPercent)}
                        rateType={rateType}
                        setRateType={editedRate('rateType', setRateType)}
                        paymentPreference={paymentPreference}
                        setPaymentPreference={edited(setPaymentPreference)}
                        locumSuperIncluded={locumSuperIncluded}
                        setLocumSuperIncluded={edited(setLocumSuperIncluded)}
                        hasOutsidePharmacyMemberAudience={hasOutsidePharmacyMemberAudience}
                        rateWeekday={rateWeekday}
                        setRateWeekday={editedRate('rateWeekday', setRateWeekday)}
                        rateSaturday={rateSaturday}
                        setRateSaturday={editedRate('rateSaturday', setRateSaturday)}
                        rateSunday={rateSunday}
                        setRateSunday={editedRate('rateSunday', setRateSunday)}
                        ratePublicHoliday={ratePublicHoliday}
                        setRatePublicHoliday={editedRate('ratePublicHoliday', setRatePublicHoliday)}
                        rateEarlyMorning={rateEarlyMorning}
                        setRateEarlyMorning={editedRate('rateEarlyMorning', setRateEarlyMorning)}
                        rateLateNight={rateLateNight}
                        setRateLateNight={editedRate('rateLateNight', setRateLateNight)}
                        handleSavePharmacyRateDefaults={handleSavePharmacyRateDefaults}
                        savingPharmacyRates={savingPharmacyRates}
                        pharmacyId={pharmacyId}
                        expandedSlots={expandedSlots}
                        slotRateRows={slotRateRows}
                        ownerBonus={ownerBonus}
                        setOwnerBonus={edited(setOwnerBonus)}
                        handleSlotRateChange={edited(handleSlotRateChange)}
                    />
                );
            case 'review':
                return (
                    <View style={{ gap: space.sm }}>
                        <Text style={styles.helper} accessibilityRole="text">
                            This is how your shift appears on the job board. Go back to change anything.
                        </Text>
                        <NativeShiftBoardPreview shift={buildShiftPostingPreview(postingDraft(), selectedPharmacy) as any} />
                        {(!isNewFtpt||purchaseRecovery.view.capability==='disabled')&&<PostShiftFeePreview pharmacyId={pharmacyId} employmentType={employmentType}
                            dates={expandedSlots.map(slot => slot.date)} editingShiftId={editingId}
                            scopeKey={`${user?.id ?? 'anonymous'}:${surface.scopeKey}`} />}
                    </View>
                );
            default: return null;
        }
    };

    useEffect(() => {
        if (!stepOrder.includes(activeStep)) {
            setActiveStep(stepOrder[stepOrder.length - 1]);
        }
    }, [activeStep, stepOrder]);

    const stepIndex = stepOrder.indexOf(activeStep);
    const goNext = () => {
        if (stepIndex < stepOrder.length - 1) setActiveStep(stepOrder[stepIndex + 1]);
    };
    const goBack = () => {
        if (stepIndex > 0) setActiveStep(stepOrder[stepIndex - 1]);
    };

    if ((surface.ready && !hasAccess) || loadError?.kind === 'access') {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="forbidden"
                    title="No access"
                    description={loadError?.kind === 'access' ? loadError.message : "You don't have permission to post shifts in this workspace."}
                    actionLabel="Go back"
                    onAction={() => router.back()}
                />
            </SafeAreaView>
        );
    }

    if (loadError) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="error"
                    title={loadError.kind === 'shift' ? 'Could not load shift' : 'Could not load pharmacies'}
                    description="Check your connection, then try again."
                    actionLabel="Try again"
                    onAction={retryInitialLoad}
                />
            </SafeAreaView>
        );
    }

    if (pharmaciesLoaded && pharmacies.length === 0) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="empty"
                    title="No pharmacies available"
                    description="You need to add or claim a pharmacy before posting a shift."
                    actionLabel="Go back"
                    onAction={() => router.back()}
                />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={[styles.content, isEmbedded && styles.contentEmbedded]} style={{ flex: 1 }} pointerEvents={hydrating ? 'none' : 'auto'}>
                {!isEmbedded ? (
                    <>
                        <Text variant="headlineMedium" style={styles.title}>
                            {editingId ? 'Edit Shift' : 'Create a New Shift'}
                        </Text>
                        <Text variant="bodyMedium" style={styles.subtitle}>
                            Follow the steps to post a new shift opportunity.
                        </Text>
                    </>
                ) : null}

                {!editingId && pharmacyId && <PrivatePostingDrafts key={`${user?.id}:${surface.scopeKey}:${pharmacyId}`}
                    pharmacyId={Number(pharmacyId)} draft={postingDraft} onRestore={restoreSavedDraft} disabled={loading || hydrating || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery} />}
                {purchaseRecovery.visible&&<PostingPurchasePanel controller={purchaseRecovery.controller} view={purchaseRecovery.view}
                    formSignature={formSignature} onReview={reviewPurchase} onAnother={startNewPurchasePosting} vacancyCount={vacancyCount} onVacancyCountChange={edited(setVacancyCount)} disabled={loading||hydrating}/>}
                <PostShiftProgress steps={stepOrder} active={activeStep}
                    onSelect={(step) => { if (editingId || stepOrder.indexOf(step) < stepOrder.indexOf(activeStep)) setActiveStep(step); }} />

                {renderStep(activeStep)}

                {error ? <HelperText type="error" accessibilityLiveRegion="polite" style={{ fontSize: 14, fontWeight: '600' }}>{error}</HelperText> : null}

            </ScrollView>

                <View style={[styles.navRow, styles.stickyFooter]}>
                    <Button
                        mode="outlined"
                        onPress={goBack}
                        disabled={stepIndex === 0}
                        style={styles.navBtnOutlined}
                        contentStyle={styles.navBtnContent}
                    >
                        Back
                    </Button>
                    {stepIndex < stepOrder.length - 1 ? (
                        <Button
                            mode="contained"
                            onPress={() => {
                                if (activeStep === 'timetable' && slots.length === 0) {
                                    setError('Add at least one date before you continue.');
                                    return;
                                }
                                goNext();
                            }}
                            style={[styles.primaryBtn, styles.navBtnPrimary]}
                            contentStyle={styles.navBtnContent}
                            labelStyle={styles.primaryBtnText}
                        >
                            Next
                        </Button>
                    ) : (
                        <Button
                            mode="contained"
                            onPress={handleSubmit}
                            disabled={!canSubmit || loading || showingPostSuccess || purchaseRecovery.view.busy || (!editingId&&purchaseRecovery.view.hasRecovery)}
                            loading={loading}
                            style={[styles.primaryBtn, styles.navBtnPrimary]}
                            contentStyle={styles.navBtnContent}
                            labelStyle={styles.primaryBtnText}
                        >
                            {editingId ? 'Update Shift' : isNewFtpt&&purchaseRecovery.view.capability!=='disabled'?'Review purchase':(isEmbedded ? 'Send Booking Request' : 'Post Shift')}
                        </Button>
                    )}
                </View>
            </KeyboardAvoidingView>

            {!editingId && <Button onPress={anotherPost} disabled={loading}>Post another</Button>}
            <Snackbar
                visible={!!toast}
                onDismiss={dismissToast}
                action={showingPostSuccess && !editingId ? { label: 'Post another', onPress: anotherPost } : showingPostSuccess ? { label: 'View shifts', onPress: dismissToast } : undefined}
                duration={2500}
            >
                {toast}
            </Snackbar>

            <DatePickerModal
                mode="multiple"
                locale="en"
                validRange={{
                    startDate: new Date(`${postingWindow.minIso}T00:00:00`),
                    endDate: new Date(`${postingWindow.maxIso}T23:59:59`),
                }}
                visible={slotDatePickerOpen}
                onDismiss={() => setSlotDatePickerOpen(false)}
                dates={selectedDateObjects}
                onConfirm={(params: any) => {
                    const pickedDates: Date[] = Array.isArray(params?.dates)
                        ? params.dates
                        : params?.date
                            ? [params.date]
                            : [];
                    const pickedIsos = pickedDates
                        .filter(Boolean)
                        .map((d) => toLocalIsoDate(d));
                    const { valid } = splitPostableDates(pickedIsos, pharmacyToday());
                    if (valid.some((d) => !selectedDateSet.has(d))) markTouched();
                    mergeSelectedDates(pickedIsos);
                    setSlotDatePickerOpen(false);
                }}
            />
            <DatePickerModal
                mode="single"
                locale="en"
                validRange={{
                    startDate: new Date(`${postingWindow.minIso}T00:00:00`),
                    endDate: new Date(`${postingWindow.maxIso}T23:59:59`),
                }}
                visible={recurringEndPickerOpen}
                onDismiss={() => setRecurringEndPickerOpen(false)}
                date={toIsoDate(slotRecurringEnd) ?? new Date()}
                onConfirm={({ date }) => {
                    const iso = date ? toLocalIsoDate(date) : undefined;
                    if (iso && iso !== slotRecurringEnd) {
                        markTouched();
                        setSlotRecurringEnd(iso);
                    }
                    setRecurringEndPickerOpen(false);
                }}
            />
            <DatePickerModal
                mode="single"
                locale="en"
                visible={escalationPicker.open}
                onDismiss={() => setEscalationPicker({ key: null, open: false })}
                date={escalationPicker.key && escalationDates[escalationPicker.key] ? new Date(escalationDates[escalationPicker.key] as string) : new Date()}
                onConfirm={({ date }) => {
                    const key = escalationPicker.key;
                    if (date && key) {
                        setPendingEscalationDate(withEscalationDate(date, escalationDates[key]));
                        // Date and time are one decision. Cancel must never schedule a default 09:00 silently.
                        setEscalationTimePicker({ key, open: true });
                    }
                    setEscalationPicker({ key: null, open: false });
                }}
            />
            <TimePickerModal
                locale="en"
                visible={escalationTimePicker.open}
                onDismiss={() => {
                    setPendingEscalationDate(null);
                    setEscalationTimePicker({ key: null, open: false });
                }}
                hours={getEscalationClock(pendingEscalationDate ?? (escalationTimePicker.key ? escalationDates[escalationTimePicker.key] : null)).hours}
                minutes={getEscalationClock(pendingEscalationDate ?? (escalationTimePicker.key ? escalationDates[escalationTimePicker.key] : null)).minutes}
                use24HourClock
                onConfirm={({ hours, minutes }) => {
                    const key = escalationTimePicker.key;
                    if (key) {
                        const next = withEscalationTime(pendingEscalationDate ?? escalationDates[key], hours, minutes);
                        if (next && next !== escalationDates[key]) {
                            markTouched();
                            setEscalation(key, next);
                        }
                    }
                    setPendingEscalationDate(null);
                    setEscalationTimePicker({ key: null, open: false });
                }}
            />
        </SafeAreaView>
    );
}
