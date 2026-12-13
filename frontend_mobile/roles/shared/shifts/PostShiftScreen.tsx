import PrivatePostingDrafts, { type FreshDraftWriteState } from './PrivatePostingDrafts';
import PostingPatterns from './PostingPatterns';
import { regionalEscalationChoices, pharmacistAdvertisingMessage, getPharmacyById, refusedPublicPharmacistAdvertising } from '@chemisttasker/shared-core';
import { capturePrivatePostingDraft, privatePostingDrafts, postingPurchaseDraftSignature, postingPurchaseSelection, privatePostingAutomaticWidening, restorePrivatePostingDraft, inspectPrivateDraftRecovery, type PrivatePostingDraftWrite, type PrivatePostingDraft, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { inspectMobilePostingPurchase, usePostingPurchase } from './usePostingPurchase';
import PostingPurchasePanel from './PostingPurchasePanel';
import { ApiError, buildPostingPurchasePayload, buildShiftPostingPayload, buildShiftPostingPreview, validateShiftPostingDraft, haveShiftPostingSlotRatesChanged, getShiftPostingOwnerAdjustedRate, shiftPostingDateWindow, splitPostableDates, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { formatPharmacyShiftInstant, formatPharmacyWallMinute, getApiConfig, remainingWorkStartInstant } from '@chemisttasker/shared-core';
import { intersectNamedPatternAudience, locumPharmacistRateError, namedPatternAutomaticDates, namedPatternAutomaticIssue,
    fetchPostingCopySeed, shiftPostingPatterns, type PostingCopySeed, type PostingPatternDetails, type PostingPatternSummary } from '@chemisttasker/shared-core';
import { idempotencyKey } from '@/features/parity/utils';
import { getSessionGeneration, readExpiredForm, watchExpiredForm } from '@/utils/authSession';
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
import { colors, radius, space } from '@/constants/tokens';
import { useShiftSurface } from './useShiftSurface';
import { shiftRoute } from './shiftSurface';
import { readHistoryShiftCopyParams } from './historyShiftCopyRoute';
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
    escalationPickerDay,
    escalationPickerWall,
    explicitEscalationInstant,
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

const reviewAudienceLabel: Record<string, string> = {
    FULL_PART_TIME: 'Your pharmacy team', LOCUM_CASUAL: 'Your favourite staff', OWNER_CHAIN: 'Your other pharmacies',
    REGION: 'Your selected region', ORG_CHAIN: 'Your organisation', PLATFORM: 'Everyone on ChemistTasker',
};
const patternTimezoneMessage = 'Couldn’t show these times. Go back and check the pharmacy’s timezone, then review again.';
const manualTimezoneMessage = 'Couldn’t find the pharmacy’s timezone. Check the pharmacy details and try again.';
const manualTimeMessage = 'That time isn’t available on this date in the pharmacy’s timezone. Choose a different time.';
const changedPharmacyWideningMessage = 'Widening times from the previous pharmacy were cleared. Choose new dates and times, use Automatic, or choose Don’t widen.';
const legacyWideningMessage = 'Review the highlighted widening dates and times, or turn widening off before continuing.';

/** A saved choice applies when its eligible audience is first reached, not just at publication. */
function postingNoticeTiers(allowed: readonly VisibilityTier[], initial: string, immediateOnly = false): readonly VisibilityTier[] {
    const start = allowed.indexOf(initial as VisibilityTier);
    return start < 0 ? [] : immediateOnly ? allowed.slice(start, start + 1) : allowed.slice(start);
}

type WideningNoticeFields = NonNullable<ShiftPostingDraft['wideningNoticeEdits']>;
type WideningNoticeField = keyof WideningNoticeFields;

type ExpiredPostingInputs = {
    site: number;
    payload: PrivatePostingDraft['payload'];
    step: StepKey;
    plan: ShiftEscalationPlan;
    notices?: WideningNoticeFields;
    baseline?: string;
    named?: PostingPatternSummary;
    saved?: Pick<PrivatePostingDraft, 'id' | 'revision'>;
    draftWrite?: PrivatePostingDraftWrite;
    timetable: {
        date: string;
        start: string;
        end: string;
        recurring: boolean;
        recurringDays: number[];
        recurringEnd: string;
        selectedDates: string[];
        selectedDateTimes: Record<string, { startTime: string; endTime: string }>;
    };
};
const wideningNoticeKeys = ['notifyPharmacyStaff', 'notifyFavoriteStaff', 'notifyChainMembers'] as const;

function wideningNoticeAuthorizationScope(roleEditScope: string): string {
    return JSON.stringify([roleEditScope, getSessionGeneration(), getApiConfig().baseURL]);
}

export default function PostShiftScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<PostShiftRawParams & {posting_purchase_id?:string|string[];posting_checkout?:string|string[];copyFromShiftId?:string|string[]}>();
    const surface = useShiftSurface();
    const { user, hasCapability } = useAuth();
    const historyRequest = readHistoryShiftCopyParams(params);
    const historyKey = historyRequest?.kind === 'history' ? `${historyRequest.pharmacyId}:${historyRequest.sourceId}` : historyRequest?.kind ?? null;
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
    const parsedParams = useMemo(() => parsePostShiftSearchParams(historyKey === null ? params : {}), [paramsKey, historyKey]);
    const { editingId, isEmbedded } = parsedParams;
    const editRecoveryBase = React.useRef<{ scope: string; site: number; signature: string } | null>(null);
    const routePharmacyId = historyRequest?.kind === 'history' ? historyRequest.pharmacyId : parsedParams.routePharmacyId;
    const hasAccess = canAccessPostShift(surface, routePharmacyId, hasCapability);
    const postingWorkspaceReady = surface.ready && hasAccess;
    const postingWorkspaceReadyRef = React.useRef(postingWorkspaceReady);
    postingWorkspaceReadyRef.current = postingWorkspaceReady;
    const historySite = historyRequest?.kind === 'history' ? historyRequest.pharmacyId : null;
    // A History link already selects its exact site while the workspace preference loads.
    const workspace = historySite !== null && (surface.scopedPharmacyId == null || surface.scopedPharmacyId === historySite)
        ? [surface.persona, historySite]
        : [surface.scopeKey, surface.scopedPharmacyId];
    const roleEditScope = JSON.stringify([user?.id, workspace, routePharmacyId, editingId, historyKey]);
    const canManageHistorySite = historySite !== null && hasCapability('MANAGE_ROSTER', historySite);
    const historySignature = JSON.stringify([roleEditScope, getSessionGeneration(), getApiConfig()?.baseURL,
        surface.ready, surface.canManageShifts, hasAccess, canManageHistorySite]);
    const historyScope = useMemo(() => ({ signature: historySignature }), [historySignature]);
    const historyScopeRef = React.useRef(historyScope);
    historyScopeRef.current = historyScope;
    const historyMounted = React.useRef(true);
    useEffect(() => {
        historyMounted.current = true;
        return () => { historyMounted.current = false; };
    }, []);
    const historyCapabilityRef = React.useRef(hasCapability);
    historyCapabilityRef.current = hasCapability;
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
    const [wideningPharmacyReview, setWideningPharmacyReview] = useState(false);
    const [rejectedManualWidening, setRejectedManualWidening] = useState<{ scope: string; keys: (keyof VisibilityDates)[] } | null>(null);
    const loadedWidening = React.useRef<{ shiftId: number; pharmacyId: number; origin: string; session: number; recovery?: boolean; dates: VisibilityDates } | null>(null);
    const [description, setDescription] = useState('');
    const [descriptionTemplate, setDescriptionTemplate] = useState<ShiftDescriptionTemplate | null>(null);
    const [descriptionTemplateLoading, setDescriptionTemplateLoading] = useState(false);
    const [descriptionTemplateError, setDescriptionTemplateError] = useState('');
    const [templateRetry, setTemplateRetry] = useState(0);
    const [descriptionTemplateSaving, setDescriptionTemplateSaving] = useState(false);
    const [descriptionTemplateAutoAppliedKey, setDescriptionTemplateAutoAppliedKey] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const postingBusyRef = React.useRef(false);
    const resettingPostRef = React.useRef(false);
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
    const [draftNoticesClearedOnMove, setDraftNoticesClearedOnMove] = useState(false);
    const [notifyPharmacyStaff, setNotifyPharmacyStaff] = useState(false);
    const [notifyFavoriteStaff, setNotifyFavoriteStaff] = useState(false);
    const [notifyChainMembers, setNotifyChainMembers] = useState(false);
    const [noticeEditor, setNoticeEditor] = useState<{
        scope: string; pharmacyId: number; saved: WideningNoticeFields; edits: WideningNoticeFields;
    } | null>(null);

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
    const isPrivateBooking = isPrivateShiftBooking(dedicatedUserId ?? (historyKey === null ? params.dedicated_user : undefined));
    const [escalationPlan, setEscalationPlan] = useState<ShiftEscalationPlan>({ mode: 'off', everyHours: 24 });
    const [escalationRegion, setEscalationRegion] = useState('');
    const [namedPattern, setNamedPattern] = useState<{ draftId: string; ownerScope: string; seed: PostingPatternDetails; notice: string } | null>(null);
    const [historyDraft, setHistoryDraft] = useState<{ draftId: string; scope: typeof historyScope; session: number; seed: PostingCopySeed } | null>(null);
    const historyCurrent = Boolean(historyDraft && historyDraft.scope === historyScope && historyKey !== null && pharmacyId === historyDraft.seed.pharmacyId);
    const historyActionIsCurrent = useCallback(() => historyKey === null || Boolean(historyMounted.current && historyCurrent
        && historyDraft?.session === getSessionGeneration() && historyScopeRef.current === historyScope
        && historySite !== null && historyCapabilityRef.current('MANAGE_ROSTER', historySite)),
    [historyKey, historyCurrent, historyDraft, historyScope, historySite]);
    const freshDraft = namedPattern ?? (historyCurrent ? historyDraft : null);
    const namedPatternId = React.useRef<string | null>(null);
    const freshWriteRef = React.useRef<{id: string; state: FreshDraftWriteState} | null>(null);
    const [freshWrite, setFreshWrite] = useState<{id: string; state: FreshDraftWriteState} | null>(null);
    const freshWriteBlocked = Boolean(namedPattern && freshWrite?.id === namedPattern.draftId && freshWrite.state !== 'idle');
    const namedWriteBlocked = (pendingOnly = false) => Boolean(namedPatternId.current) && freshWriteRef.current?.id === namedPatternId.current
        && (pendingOnly ? freshWriteRef.current?.state === 'pending' : freshWriteRef.current?.state !== 'idle');
    const patternTransition = React.useRef(false);
    const patternFormGeneration = React.useRef(0);
    const [patternSchedule, setPatternSchedule] = useState<{ key: string; dates: Record<string, string> } | null>(null);
    const [patternApproval, setPatternApproval] = useState('');
    const [restoredRelativeDraftId, setRestoredRelativeDraftId] = useState<string | null>(null);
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
        namedPatternId.current = null; setNamedPattern(null); setHistoryDraft(null); setRestoredRelativeDraftId(null); setPatternSchedule(null); setPatternApproval('');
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
        setRejectedManualWidening(null);
        setWideningPharmacyReview(false);
        loadedWidening.current = null;
        setEscalationPlan({ mode: 'off', everyHours: 24 });
        setToast('');
        setError('');
        // Reset new fields
        setSlotRateRows([]);
        setDraftNoticesClearedOnMove(false);
        setNotifyPharmacyStaff(false);
        setNotifyFavoriteStaff(false);
        setNotifyChainMembers(false);
        setNoticeEditor(null);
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
    const pharmacyAudiences = useMemo<VisibilityTier[]>(() => {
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
    const allowedVis = useMemo(() => namedPattern ? intersectNamedPatternAudience(pharmacyAudiences, namedPattern.seed.eligibleAudience)
        : pharmacyAudiences, [pharmacyAudiences, namedPattern]);
    const selectedPharmacy = useMemo(
        () => pharmacies.find((x) => x.id === pharmacyId),
        [pharmacyId, pharmacies]
    );
    const regionalChoices = regionalEscalationChoices(selectedPharmacy);
    const regionalChoiceKey = regionalChoices.join('|');
    useEffect(() => { setEscalationRegion(current => regionalChoices.includes(current) ? current : ''); }, [pharmacyId, regionalChoiceKey]);
    const pharmacyToday = () => pharmacyPostingDate(selectedPharmacy?.timezone, new Date(), selectedPharmacy?.state, selectedPharmacy?.postcode);
    const rawManualTimeZone = selectedPharmacy?.resolvedTimezone ?? selectedPharmacy?.timezone;
    const manualTimeZone = typeof rawManualTimeZone === 'string' ? rawManualTimeZone.trim() : undefined;
    const manualSession = getSessionGeneration();
    const manualOrigin = getApiConfig().baseURL;
    const manualAuthoringScope = JSON.stringify([user?.id, surface.scopeKey, pharmacyId, manualTimeZone, manualSession, manualOrigin,
        editingId, namedPattern?.draftId, isPrivateBooking]);
    const manualScope = JSON.stringify([manualAuthoringScope, initialAudience, escalationRegion, allowedVis, escalationPlan.mode]);
    const startingTier = allowedVis.indexOf(initialAudience as VisibilityTier);
    const editableWideningKeys = startingTier < 0 ? [] : allowedVis.slice(startingTier + 1).map(tier => tier.toLowerCase());
    const editableWideningKey = editableWideningKeys.join(',');
    const liveManualScope = React.useRef(manualScope);
    const manualPickerScope = React.useRef<{ scope: string } | null>(null);
    if (liveManualScope.current !== manualScope) {
        liveManualScope.current = manualScope;
        manualPickerScope.current = null;
    }
    const postingSessionIsCurrent = () => manualSession === getSessionGeneration() && manualOrigin === getApiConfig().baseURL;
    const manualScopeIsCurrent = () => liveManualScope.current === manualScope && postingSessionIsCurrent();
    const renderedManualPicker = manualPickerScope.current;
    const manualPickerIsCurrent = () => renderedManualPicker?.scope === manualScope
        && manualPickerScope.current === renderedManualPicker && manualScopeIsCurrent();
    const manualToday = manualTimeZone ? formatPharmacyWallMinute(new Date().toISOString(), manualTimeZone).slice(0, 10) : '';
    const openManualPicker = (setPicker: typeof setEscalationPicker, choice: React.SetStateAction<typeof escalationPicker>) => {
        if (!manualScopeIsCurrent() || escalationPlan.mode !== 'custom' || isPrivateBooking) return;
        if (!manualToday) { setError(manualTimezoneMessage); return; }
        manualPickerScope.current = { scope: manualScope };
        setPendingEscalationDate(null);
        setPicker(choice);
    };
    const legacyWideningNeedsReview = escalationPlan.mode === 'custom' && !isPrivateBooking
        && Object.values(escalationDates).some(value => value && !explicitEscalationInstant(value));
    const storedWidening = loadedWidening.current;
    const hasWideningTimes = Object.values(escalationDates).some(Boolean);
    const retainingPublishedTimes = storedWidening && (editingId != null
        ? !storedWidening.recovery && storedWidening.shiftId === editingId : storedWidening.recovery) &&
        storedWidening.pharmacyId === Number(pharmacyId) && storedWidening.origin === manualOrigin && storedWidening.session === manualSession &&
        Object.entries(escalationDates).every(([tier, instant]) => !instant ||
            (explicitEscalationInstant(instant) && instant === storedWidening.dates[tier as keyof VisibilityDates]));
    const ordinaryWideningNeedsZone = !manualToday && (
        (escalationPlan.mode === 'auto' && !namedPattern && !restoredRelativeDraftId)
        || (escalationPlan.mode === 'custom' && hasWideningTimes && !retainingPublishedTimes));
    const manualWideningProblem = isPrivateBooking ? ''
        : ordinaryWideningNeedsZone ? manualTimezoneMessage
        : escalationPlan.mode !== 'custom' ? ''
        : wideningPharmacyReview && editableWideningKeys.length > 0 ? changedPharmacyWideningMessage
        : rejectedManualWidening?.scope === manualAuthoringScope
            && rejectedManualWidening.keys.some(key => editableWideningKeys.includes(key))
            ? manualTimeMessage : legacyWideningNeedsReview ? legacyWideningMessage : '';
    const liveManualWideningProblem = React.useRef('');
    liveManualWideningProblem.current = manualWideningProblem;
    const ordinaryWideningKey = JSON.stringify([manualScope, initialAudience, escalationRegion, escalationPlan, escalationDates]);
    const liveOrdinaryWideningKey = React.useRef(ordinaryWideningKey);
    liveOrdinaryWideningKey.current = ordinaryWideningKey;
    const ordinaryWideningIsCurrent = () => {
        if (liveOrdinaryWideningKey.current === ordinaryWideningKey) return true;
        setError('Widening changed. Review the latest times before continuing.');
        return false;
    };
    useEffect(() => {
        setRejectedManualWidening(previous => {
            if (!previous || previous.scope !== manualAuthoringScope || escalationPlan.mode !== 'custom') return null;
            const keys = previous.keys.filter(key => editableWideningKey.split(',').includes(key));
            if (keys.length === previous.keys.length) return previous;
            return keys.length ? { ...previous, keys } : null;
        });
    }, [manualAuthoringScope, escalationPlan.mode, editableWideningKey]);
    useEffect(() => {
        if (escalationPlan.mode !== 'custom') setWideningPharmacyReview(false);
    }, [escalationPlan.mode]);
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
        if (!selectedPharmacy || editingId || historyKey !== null) return;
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
    }, [selectedPharmacy, editingId, pharmacyId, historyKey]);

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

    // Match the Web Post Shift one-time choices across the permitted widening tiers.
    // An edit can use only the manager projection for the exact current scope.
    const currentNoticeAuthorization = wideningNoticeAuthorizationScope(roleEditScope);
    const canEditNotices = Boolean(editingId && pharmacyId && hasAccess && surface.ready && hasCapability('MANAGE_ROSTER', pharmacyId));
    const editableNotices = canEditNotices && noticeEditor?.scope === currentNoticeAuthorization
        && noticeEditor.pharmacyId === pharmacyId ? noticeEditor : undefined;
    const noticeResetOnPharmacyMove = Boolean(canEditNotices && !isPrivateBooking && selectedPharmacy
        && noticeEditor?.scope === currentNoticeAuthorization && noticeEditor.pharmacyId !== pharmacyId);
    const noticeTiers = !isPrivateBooking && (!editingId || editableNotices)
        ? postingNoticeTiers(allowedVis, initialAudience, isEmbedded) : [];
    const showNotifyPharmacyStaff = noticeTiers.length > 0;
    const showNotifyFavoriteStaff = noticeTiers.some(tier => tier !== 'FULL_PART_TIME');
    const showNotifyChainMembers = noticeTiers.some(tier => canNotifyShiftChainMembers(allowedVis, tier));
    const noticeAvailability = {
        notifyPharmacyStaff: showNotifyPharmacyStaff,
        notifyFavoriteStaff: showNotifyFavoriteStaff,
        notifyChainMembers: showNotifyChainMembers,
    };
    const noticeControlKey = JSON.stringify([currentNoticeAuthorization, pharmacyId, initialAudience, noticeTiers, Boolean(editableNotices)]);
    const liveNoticeControl = React.useRef({ key: noticeControlKey });
    if (liveNoticeControl.current.key !== noticeControlKey) liveNoticeControl.current = { key: noticeControlKey };
    const renderedNoticeControl = liveNoticeControl.current;
    const editNoticeControlIsCurrent = () => liveNoticeControl.current === renderedNoticeControl
        && roleEditScopeRef.current === roleEditScope && postingSessionIsCurrent();
    const editNoticeValues = editableNotices?.edits;
    const noticeValue = (field: WideningNoticeField, createValue: boolean) => editingId
        ? editNoticeValues?.[field] ?? editableNotices?.saved[field] ?? false
        : createValue;
    const escalationTierKey = allowedVis.join(',');
    useEffect(() => {
        if (escalationPlan.mode === 'auto' && !isPrivateBooking && !namedPattern && !restoredRelativeDraftId) {
            const dates = automaticShiftEscalationDates(allowedVis, initialAudience, escalationPlan.everyHours);
            setEscalationDates(Object.fromEntries(Object.entries(dates).map(([tier, value]) => [tier.toLowerCase(), value])) as VisibilityDates);
        }
    }, [escalationTierKey, initialAudience, escalationPlan.mode, escalationPlan.everyHours, isPrivateBooking, namedPattern, restoredRelativeDraftId]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (editingId || (historyKey !== null && !historyCurrent)) return;
        if (!showNotifyPharmacyStaff) setNotifyPharmacyStaff(false);
        if (!showNotifyFavoriteStaff) setNotifyFavoriteStaff(false);
        if (!showNotifyChainMembers) setNotifyChainMembers(false);
    }, [showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, editingId, historyKey, historyCurrent]);

    // Ensure initial audience stays within allowed tiers
    useEffect(() => {
        if (!freshDraft && !restoredRelativeDraftId && historyKey === null && allowedVis.length && !allowedVis.includes(initialAudience as VisibilityTier)) {
            setInitialAudience(allowedVis[0]);
        }
    }, [allowedVis, initialAudience, freshDraft, restoredRelativeDraftId, historyKey]);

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
        if (!freshDraft && !restoredRelativeDraftId && historyKey === null && allowedVis.length) {
            setInitialAudience((prev) => {
                if (editingId && loadedVisibilityRef.current && allowedVis.includes(loadedVisibilityRef.current as VisibilityTier)) {
                    return loadedVisibilityRef.current;
                }
                return prev && allowedVis.includes(prev as VisibilityTier) ? prev : allowedVis[0];
            });
        }
    }, [allowedVis, pharmacyId, editingId, freshDraft, restoredRelativeDraftId, historyKey]);

    const hydrateShift = useCallback((data: any, currentPharmacies: PharmacyOption[], gen: number, options?: { rateDefaults?: boolean; noticeScope?: string }) => {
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
            setLoadError({ kind: 'access', message: 'You do not have access to this shift. If you think this is a mistake, contact the pharmacy’s owner or admin.' });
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
        setPharmacyId(Number.isSafeInteger(hydratedPharmacyId) && hydratedPharmacyId > 0 ? hydratedPharmacyId : '');
        if (editingId != null) {
            const choices = data.wideningNoticeChoices;
            const scope = options?.noticeScope;
            const authorizedResponse = Number(data.id) === editingId && hydratedPharmacyId > 0 && scope !== undefined
                && scope === wideningNoticeAuthorizationScope(roleEditScope)
                && choices !== null && typeof choices === 'object' && !Array.isArray(choices);
            if (authorizedResponse) {
                const saved: WideningNoticeFields = {};
                for (const key of wideningNoticeKeys) {
                    if (typeof choices[key] === 'boolean') saved[key] = choices[key];
                }
                setNoticeEditor({ scope, pharmacyId: hydratedPharmacyId, saved, edits: {} });
            } else {
                setNoticeEditor(null);
            }
        }
        if (editingId != null && Number(data.id) === editingId && data.roleChangeRequiresNewPost === true) {
            setLockedRoleScope(roleEditScope);
        } else {
            setLockedRoleScope(null);
        }
        setRoleNeeded(data.role_needed ?? data.roleNeeded ?? data.role ?? 'PHARMACIST');
        setEmploymentType(data.employment_type ?? data.employmentType ?? 'LOCUM');
        const vis = data.visibility ?? '';
        recoveryAudience.current = vis;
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
        loadedWidening.current = { shiftId: Number(data.id), pharmacyId: hydratedPharmacyId,
            origin: getApiConfig().baseURL, session: getSessionGeneration(), dates: escalations };
        setWideningPharmacyReview(false);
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
        if (namedPatternId.current || historyKey !== null) return;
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
    }, [editingId, parsedParams, historyKey]);

    useEffect(() => {
        applyBookingPrefillFromParams();
    }, [applyBookingPrefillFromParams]);

    const runInitLoad = useCallback(async (preserveDraft = false) => {
        if (!postingWorkspaceReadyRef.current) return;
        const gen = ++loadGenRef.current;
        const isCurrent = () => postingWorkspaceReadyRef.current
            && gen === loadGenRef.current && roleEditScopeRef.current === roleEditScope;
        const noticeScope = wideningNoticeAuthorizationScope(roleEditScope);
        setLoadError(null);
        setLoading(true);
        if (!preserveDraft) setLockedRoleScope(null);
        if (editingId) setNoticeEditor(null);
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
                        const exact = recovery.exactPayload;
                        loadedWidening.current = { shiftId: recovery.resultId, pharmacyId: Number(exact.pharmacy),
                            origin: getApiConfig().baseURL, session: getSessionGeneration(), recovery: true,
                            dates: { locum_casual: String(exact.escalate_to_locum_casual ?? ''),
                                owner_chain: String(exact.escalate_to_owner_chain ?? ''), region: String(exact.escalate_to_region ?? ''),
                                org_chain: String(exact.escalate_to_org_chain ?? ''), platform: String(exact.escalate_to_platform ?? '') } };
                        setFtptPayMode(values.min_annual_salary != null || values.max_annual_salary != null ? 'ANNUAL' : 'HOURLY');
                        setMinHourly(toRateInputString(values.min_hourly_rate));
                        setMaxHourly(toRateInputString(values.max_hourly_rate));
                        setMinAnnual(toRateInputString(values.min_annual_salary));
                        setMaxAnnual(toRateInputString(values.max_annual_salary));
                        setNotifyPharmacyStaff(Boolean(values.notify_pharmacy_staff));
                        setNotifyFavoriteStaff(Boolean(values.notify_favorite_staff));
                        setNotifyChainMembers(Boolean(values.notify_chain_members));
                        setToast('Your last shift was posted but your changes did not save. Post saves them to that shift; Start over discards them.');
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
            hydrateShift(result.shift, pharmacyList, gen, { noticeScope });
            const currentSite = Number(result.shift.pharmacy ?? result.shift.pharmacyId ?? result.shift.pharmacyDetail?.id);
            if (Number(result.shift.id) === editingId && currentSite > 0) {
                editRecoveryBase.current = { scope: noticeScope, site: currentSite, signature: postingPurchaseDraftSignature(result.shift) };
            }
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
        if (historyKey !== null) return;
        if (!postingWorkspaceReady) {
            if (prevInitScopeRef.current) loadGenRef.current += 1;
            prevRoleEditScopeRef.current = null;
            prevInitScopeRef.current = null;
            return;
        }
        if (prevRoleEditScopeRef.current !== roleEditScope || shouldTriggerPostShiftInit(prevInitScopeRef.current, currentInitScope)) {
            prevRoleEditScopeRef.current = roleEditScope;
            prevInitScopeRef.current = currentInitScope;
            void runInitLoad();
        }
    }, [currentInitScope, roleEditScope, runInitLoad, historyKey, postingWorkspaceReady]);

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
        if (historyKey !== null && !historyCurrent) return;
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
                    !editingId && historyKey === null &&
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
    }, [pharmacyId, roleNeeded, editingId, templateRetry, historyKey, historyCurrent]);

    const handleUseDescriptionTemplate = useCallback(() => {
        if (!descriptionTemplate?.description) return;
        setDescription(descriptionTemplate.description);
    }, [descriptionTemplate]);

    const handleSaveDescriptionTemplate = useCallback(async () => {
        if (!historyActionIsCurrent() || roleEditScopeRef.current !== roleEditScope) return;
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
        const stillCurrent = () => mutation === templateMutationGen.current && templateScopeRef.current === scope
            && roleEditScopeRef.current === roleEditScope && historyActionIsCurrent();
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
    }, [description, descriptionTemplateSaving, descriptionTemplateLoading, descriptionTemplateError, pharmacyId, roleNeeded, templateScope,
        roleEditScope, historyActionIsCurrent]);

    const handleDeleteDescriptionTemplate = useCallback(() => {
        if (!historyActionIsCurrent() || roleEditScopeRef.current !== roleEditScope) return;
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
                        if (templateScopeRef.current !== scope || roleEditScopeRef.current !== roleEditScope || !historyActionIsCurrent()) return;
                        const mutation = ++templateMutationGen.current;
                        const stillCurrent = () => mutation === templateMutationGen.current && templateScopeRef.current === scope
                            && roleEditScopeRef.current === roleEditScope && historyActionIsCurrent();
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
    }, [descriptionTemplate, descriptionTemplateSaving, templateScope, roleEditScope, historyActionIsCurrent]);

    const handleSavePharmacyRateDefaults = useCallback(async () => {
        if (!historyActionIsCurrent() || roleEditScopeRef.current !== roleEditScope) return;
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
        const stillCurrent = () => mutation === rateMutationGen.current && templateScopeRef.current === scope
            && roleEditScopeRef.current === roleEditScope && historyActionIsCurrent();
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
        roleEditScope,
        historyActionIsCurrent,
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
        description, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, wideningNoticeEdits: editNoticeValues, paymentPreference, locumSuperIncluded,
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
        if (!historyActionIsCurrent() || resettingPostRef.current) return;
        markTouched();
        return fn(...args);
    };
    const noticeSetter = (field: WideningNoticeField, setCreateValue: React.Dispatch<React.SetStateAction<boolean>>) =>
        (next: React.SetStateAction<boolean>) => {
            if (!editNoticeControlIsCurrent() || resettingPostRef.current || postingBusyRef.current) return;
            if (!editingId) {
                edited(setCreateValue)(next);
                return;
            }
            if (!editableNotices || !noticeAvailability[field]) return;
            markTouched();
            setNoticeEditor(current => {
                if (!current || current.scope !== currentNoticeAuthorization || current.pharmacyId !== pharmacyId) return current;
                const previous = current.edits[field] ?? current.saved[field] ?? false;
                return { ...current, edits: { ...current.edits, [field]: typeof next === 'function' ? next(previous) : next } };
            });
        };
    const chooseDraftPharmacy = (next: React.SetStateAction<number | ''>) => {
        const site = typeof next === 'function' ? next(pharmacyId) : next;
        if (site === pharmacyId || postingBusyRef.current) return;
        // Retire outstanding picker and submit callbacks synchronously, before React renders the site change.
        liveManualScope.current = '';
        manualPickerScope.current = null;
        liveOrdinaryWideningKey.current = '';
        setEscalationPicker({ key: null, open: false });
        setEscalationTimePicker({ key: null, open: false });
        setPendingEscalationDate(null);
        if (!editingId && !isPrivateBooking && escalationPlan.mode === 'custom'
            && (hasWideningTimes || rejectedManualWidening?.keys.length || wideningPharmacyReview)) {
            setEscalationDates({});
            setRejectedManualWidening(null);
            setWideningPharmacyReview(true);
        }
        liveNoticeControl.current = { key: '' };
        if (!editingId && !isPrivateBooking && pharmacyId) {
            if (notifyPharmacyStaff || notifyFavoriteStaff || notifyChainMembers) setDraftNoticesClearedOnMove(true);
            setNotifyPharmacyStaff(false);
            setNotifyFavoriteStaff(false);
            setNotifyChainMembers(false);
        }
        setNoticeEditor(current => current ? { ...current, edits: {} } : null);
        setPharmacyId(site);
    };
    const editedRate = <T,>(field: string, setter: React.Dispatch<React.SetStateAction<T>>) => (next: React.SetStateAction<T>) => {
        if (!historyActionIsCurrent() || resettingPostRef.current) return;
        if (manualRateEdits.current.pharmacyId !== pharmacyId) {
            manualRateEdits.current = { pharmacyId, fields: new Set() };
        }
        manualRateEdits.current.fields.add(field);
        markTouched();
        setter(next);
    };

    const requiresAutomaticReview = Boolean((namedPattern || restoredRelativeDraftId) && escalationPlan.mode === 'auto' && !isPrivateBooking);
    const validRegion = regionalChoices.includes(escalationRegion) ? escalationRegion : '';
    const patternReviewProblem = freshDraft || (restoredRelativeDraftId && !isPrivateBooking)
        ? (!allowedVis.includes(initialAudience as VisibilityTier) ? 'Choose who sees this shift first.'
            : initialAudience === 'REGION' && !validRegion ? 'Choose a current organisation region.'
                : pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, initialAudience)
                  || (requiresAutomaticReview ? namedPatternAutomaticIssue(allowedVis, initialAudience, validRegion,
                      pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, 'PLATFORM')) : ''))
        : '';
    const patternScheduleKey = requiresAutomaticReview && !patternReviewProblem && (!isLocumLike || slots.length > 0)
        ? JSON.stringify([namedPattern?.draftId ?? restoredRelativeDraftId, manualAuthoringScope, roleNeeded, employmentType, initialAudience, validRegion, allowedVis, escalationPlan.everyHours, slots]) : '';
    const patternDates = patternScheduleKey && patternSchedule?.key === patternScheduleKey ? patternSchedule.dates : null;
    const patternTimeZone = selectedPharmacy?.resolvedTimezone ?? selectedPharmacy?.timezone;
    const patternLocalTimes = patternDates ? Object.entries(patternDates).map(([tier, stamp]) =>
        ({ tier, label: formatPharmacyShiftInstant(stamp, patternTimeZone) })) : [];
    const patternTimesReadable = patternLocalTimes.length > 0 && patternLocalTimes.every(({ label }) => label !== null);
    const patternReviewKey = patternTimesReadable ? JSON.stringify([patternScheduleKey, patternDates, patternTimeZone]) : '';
    const patternReviewApproved = Boolean(patternReviewKey && patternApproval === patternReviewKey);
    const livePatternReviewKey = React.useRef('');
    livePatternReviewKey.current = activeStep === 'review' ? patternReviewKey : '';
    const livePatternApprovalKey = React.useRef('');
    livePatternApprovalKey.current = activeStep === 'review' && patternReviewApproved ? patternReviewKey : '';
    useEffect(() => { setPatternApproval(''); }, [patternTimeZone]);
    useEffect(() => {
        if (patternSchedule && patternSchedule.key !== patternScheduleKey) {
            setPatternSchedule(null); setPatternApproval('');
            return;
        }
        if (activeStep !== 'review' || !patternScheduleKey || patternDates) return;
        setPatternSchedule({ key: patternScheduleKey, dates: namedPatternAutomaticDates(allowedVis, initialAudience, escalationPlan.everyHours) });
    }, [activeStep, patternScheduleKey, patternSchedule, patternDates, allowedVis, initialAudience, escalationPlan.everyHours]);
    const ensurePatternReview = () => {
        if (patternReviewProblem) { setError(patternReviewProblem); return false; }
        if (!requiresAutomaticReview) return true;
        if (patternLocalTimes.length > 0 && !patternTimesReadable) {
            setError(patternTimezoneMessage); return false;
        }
        if (patternDates && Object.values(patternDates).some(stamp => Date.parse(stamp) <= Date.now())) {
            setPatternApproval(''); setPatternSchedule(null);
            setError('The automatic widening times have expired. Review the updated times.'); return false;
        }
        if (activeStep !== 'review' || !patternDates || !Object.keys(patternDates).length || !patternReviewApproved
            || livePatternApprovalKey.current !== patternReviewKey) {
            setError('Confirm the new audiences and widening times in Review before continuing.'); return false;
        }
        return true;
    };
    const postingDraft = (): ShiftPostingDraft => ({ pharmacyId, roleNeeded, employmentType, description, vacancyCount, workloadTags, supportOnShift, mustHave, niceToHave, dedicatedUserId, singleUserOnly, rateType, ownerBonus, paymentPreference, locumSuperIncluded, rateWeekday, rateSaturday, rateSunday, ratePublicHoliday, rateEarlyMorning, rateLateNight, ftptPayMode, minHourly, maxHourly, minAnnual, maxAnnual, superPercent, slots, expandedSlots, slotRateRows, canPostAnonymously, showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, wideningNoticeEdits: editNoticeControlIsCurrent() ? editNoticeValues : undefined, hasTravel, hasAccommodation, isUrgent, flexibleTiming, visibility: initialAudience, escalationRegion, editingShiftId: editingId, postAnonymously: hideName, escalationDates: requiresAutomaticReview ? patternDates ?? {} : { LOCUM_CASUAL: escalationDates.locum_casual, OWNER_CHAIN: escalationDates.owner_chain, REGION: escalationDates.region, ORG_CHAIN: escalationDates.org_chain, PLATFORM: escalationDates.platform }, slotsModified: areSlotsModified(), ratesModified: areRatesModified() });
    const purchaseDraftRef=React.useRef<PrivatePostingDraft|null>(null);
    const privateDraftWriteRef=React.useRef<PrivatePostingDraftWrite|null>(null);
    const [, refreshPrivateDraftWrite] = useState(0);
    const notifyPrivateDraftWrite = () => refreshPrivateDraftWrite(value => value + 1);
    const purchaseDraftScope=JSON.stringify([roleEditScope, surface.scopeKey, pharmacyId, manualOrigin, manualSession]);
    const purchaseDraftScopeRef=React.useRef(purchaseDraftScope);
    if(purchaseDraftScopeRef.current!==purchaseDraftScope){purchaseDraftRef.current=null;privateDraftWriteRef.current=null;purchaseDraftScopeRef.current=purchaseDraftScope;}
    const purchasePayload = buildPostingPurchasePayload(postingDraft());
    const formSignature = manualWideningProblem ? 'widening-times-need-review'
        : requiresAutomaticReview
            ? (livePatternApprovalKey.current
                ? postingPurchaseDraftSignature({ posting: purchasePayload, pharmacyTimeZoneReview: livePatternApprovalKey.current })
                : 'widening-times-need-review')
            : postingPurchaseDraftSignature(purchasePayload);
    const isNewFtpt=!editingId&&['FULL_TIME','PART_TIME'].includes(employmentType);
    const postingSurface=surface.persona&&['owner','organization','admin'].includes(surface.persona)?surface.persona as PostingPurchaseSurface:null;
    const purchaseRecovery=usePostingPurchase({userId:user?.id,pharmacyId,surface:postingSurface,enabled:!editingId&&postingWorkspaceReady&&!hydrating&&(historyKey===null||historyCurrent),
      applicable:isNewFtpt,params,scopeKey:historyCurrent?historySignature:surface.scopeKey,formSignature,freshCopyDraftId:freshDraft?.draftId,
      onDraftSaved:row=>{if(historyActionIsCurrent())purchaseDraftRef.current=row;}});
    const patternOwnerScope = JSON.stringify([roleEditScope, pharmacyId, getSessionGeneration()]);
    const namedScopeChanged = Boolean(namedPattern && namedPattern.ownerScope !== patternOwnerScope);
    const patternScope = JSON.stringify([patternOwnerScope, hasAccess, paramsKey,
        purchaseRecovery.locator.kind, pharmacyAudiences, regionalChoiceKey,
        pharmacistAdvertisingMessage(selectedPharmacy, 'PHARMACIST', 'PLATFORM'), getApiConfig()?.baseURL]);
    const patternScopeRef = React.useRef(patternScope);
    patternScopeRef.current = patternScope;
    useEffect(() => () => { patternScopeRef.current = 'disposed'; }, []);
    const purchaseLive = React.useRef(purchaseRecovery);
    purchaseLive.current = purchaseRecovery;
    useEffect(() => {
        if (!namedScopeChanged || historyKey !== null) return;
        resetForm({ times: { startTime: '09:00', endTime: '17:00' } });
        setPharmacyId(pharmacyId); setActiveStep('details'); touchedRef.current = false;
        purchaseDraftRef.current = null;
    }, [namedScopeChanged, pharmacyId, resetForm, historyKey]);
    const canUsePatterns = Boolean(pharmacyId && user?.id != null && postingSurface && surface.ready !== false
        && historyKey === null && hasAccess && selectedPharmacy && !editingId && !isEmbedded && !isPrivateBooking && parsedParams.dedicatedUserId == null);
    const canLeavePatternDraft = async (actor: string | number, site: number, surfaceName: PostingPurchaseSurface, current: () => boolean,
        ownedRejectedId?: string) => {
        const config = getApiConfig();
        const available = () => current() && purchaseLive.current.locator.kind === 'none'
            && !purchaseLive.current.controller?.getState().busy && !purchaseLive.current.view.hasRecovery
            && !purchaseLive.current.view.quote && !purchaseLive.current.view.purchase;
        if (!available()) return false;
        const retained = await inspectMobilePostingPurchase({environment:config.baseURL,userId:actor,pharmacyId:site,
            surface:surfaceName,platform:'mobile'});
        if (!available() || retained.pending || retained.purchaseId || retained.draftWrite) return false;
        const legacyStore = mobilePendingIntentStore(config.baseURL, actor, 'shift.create');
        const legacy = await legacyStore.load();
        if (!available()) return false;
        if (!legacy) return true;
        if (!ownedRejectedId || legacy.key !== ownedRejectedId || legacy.resultId !== undefined
            || (legacy as typeof legacy & { rejected?: boolean }).rejected !== true) return false;
        // Only the user's explicit Start blank may release this exact terminal
        // rejection. Recheck exact identity, result and screen scope together
        // inside the adapter's lock rather than using general receipt cleanup.
        return await legacyStore.clearRejected(ownedRejectedId, available) && available();
    };
    const namedDraftCurrent = () => Boolean(namedPattern && namedPatternId.current === namedPattern.draftId
        && patternScopeRef.current === patternScope && getSessionGeneration() === patternSession);
    const patternSession = getSessionGeneration();
    const trackNamedWrite = (state: FreshDraftWriteState) => {
        if (!namedPattern || !namedDraftCurrent()) return;
        const next = { id: namedPattern.draftId, state };
        freshWriteRef.current = next; setFreshWrite(next);
    };
    const trackNamedDraft = (row: PrivatePostingDraft) => {
        if (namedPattern && namedDraftCurrent() && row.id === namedPattern.draftId && row.pharmacy_id === pharmacyId
            && row.revision > (purchaseDraftRef.current?.revision ?? 0)) purchaseDraftRef.current = row;
    };
    const canSaveNamedDraft = async () => {
        if (!namedPattern || !pharmacyId || user?.id == null || !postingSurface || patternTransition.current || postingBusyRef.current
            || resettingPostRef.current || postSuccessDestinationRef.current || !namedDraftCurrent()) return false;
        return canLeavePatternDraft(user.id, pharmacyId, postingSurface,
            () => namedDraftCurrent() && !patternTransition.current && !postingBusyRef.current && !resettingPostRef.current);
    };
    const [historyRetry, setHistoryRetry] = useState(0);
    const [historyFailure, setHistoryFailure] = useState<{ scope: typeof historyScope; text: string; retry: boolean } | null>(null);
    const historyOrigin = React.useRef<typeof historyScope | null>(null);
    const historyPermissionLost = React.useRef(false);
    useEffect(() => {
        if (!historyRequest || historyCurrent || !surface.ready) return;
        let active = true;
        const session = getSessionGeneration();
        const scopeIsCurrent = () => active && historyScopeRef.current === historyScope && getSessionGeneration() === session;
        const fail = (text: string, retry = false) => { if (scopeIsCurrent()) setHistoryFailure({ scope: historyScope, text, retry }); };
        if (historyRequest.kind === 'invalid') { fail('Open History and choose Copy to new draft again.'); return; }
        const { sourceId, pharmacyId: site } = historyRequest;
        const current = () => scopeIsCurrent() && historyCapabilityRef.current('MANAGE_ROSTER', site);
        if (!postingSurface || !hasAccess || !surface.canManageShifts || !canManageHistorySite || !current() || user?.id == null
            || (surface.persona === 'admin' && surface.scopedPharmacyId !== site)
            || (surface.scopedPharmacyId != null && surface.scopedPharmacyId !== site)) {
            if (historyOrigin.current) historyPermissionLost.current = true;
            fail('This pharmacy is not available in your current workspace.'); return;
        }
        const sameSeedStillLoading = historyOrigin.current?.signature === historyScope.signature && !namedPatternId.current;
        if (historyPermissionLost.current || (historyOrigin.current !== null && historyOrigin.current !== historyScope && !sameSeedStillLoading) || freshDraft) {
            fail('Your shift or pharmacy workspace changed. Open History and choose the shift again.'); return;
        }
        historyOrigin.current = historyScope;
        setHistoryFailure(null);
        const actor = user.id;
        const canReplace = () => current() && !touchedRef.current && !purchaseDraftRef.current && !postingBusyRef.current
            && !postSuccessDestinationRef.current && !patternTransition.current && !namedPatternId.current;
        const recoveryMessage = 'Review your existing draft, posting purchase or posting request first. Nothing was changed.';
        const available = () => canLeavePatternDraft(actor, site, postingSurface, canReplace);
        const load = async () => {
            if (!canReplace()) { fail(recoveryMessage); return; }
            try {
                if (!await available()) { fail(recoveryMessage); return; }
                const response = await fetchPharmaciesService({});
                if (!canReplace()) { fail(recoveryMessage); return; }
                const list = (Array.isArray(response) ? response : Array.isArray((response as any)?.results) ? (response as any).results : []) as PharmacyOption[];
                if (!list.some(pharmacy => pharmacy.id === site)) { fail('This pharmacy is not available in your current workspace.'); return; }
                const seed = await fetchPostingCopySeed(sourceId, site);
                if (!await available()) { fail(recoveryMessage); return; }
                if (!current() || seed.pharmacyId !== site) { fail('This shift is no longer available to copy in this pharmacy.'); return; }
                const draftId = idempotencyKey();
                const { job } = seed;
                patternFormGeneration.current++;
                resetForm({ times: { startTime: '09:00', endTime: '17:00' } });
                namedPatternId.current = draftId;
                purchaseDraftRef.current = null;
                recoveredShiftRef.current = null;
                setPharmacies(list); setPharmaciesLoaded(true); setPharmacyId(site);
                setRoleNeeded(job.roleNeeded); setEmploymentType(job.employmentType);
                const templateKey = `${site}:${job.roleNeeded}`;
                setDescriptionTemplateAutoAppliedKey(templateKey); latestTemplateAppliedKeyRef.current = templateKey;
                setDescription(job.description);
                setWorkloadTags(normalizeWorkloadTags(skillsRegistry as any, job.workloadTags));
                setSupportOnShift(job.supportOnShift);
                setMustHave(normalizeShiftRequirements(skillsRegistry as any, job.mustHave));
                setNiceToHave(normalizeShiftRequirements(skillsRegistry as any, job.niceToHave));
                recoverySoftwarePharmacy.current = site;
                setSingleUserOnly(job.singleUserOnly); setFlexibleTiming(job.flexibleTiming);
                setHistoryDraft({ draftId, scope: historyScope, session, seed });
                setLoadError(null); setLoading(false); setActiveStep('details');
            } catch (cause) {
                const status = (cause as ApiError)?.status;
                fail([401, 403, 404].includes(status)
                    ? 'This shift is no longer available to copy in this pharmacy.'
                    : 'We could not safely open a copy. No saved draft or posting request was changed.',
                ![401, 403, 404].includes(status));
            }
        };
        void load();
        return () => { active = false; };
    }, [historyScope, historyCurrent, historyRetry, surface.ready]);
    const applyPostingPattern = async (row: PostingPatternSummary, isDialogCurrent: () => boolean,
        recovery?: { baseline: string; draftId?: string }) => {
        if (!canUsePatterns || !pharmacyId || row.pharmacyId !== pharmacyId || user?.id == null || !postingSurface
            || hydrating || loading || patternTransition.current) return 'This pharmacy is no longer available for a new draft.';
        if (privateDraftWriteRef.current || namedWriteBlocked(true)) return 'Resolve the pending private draft save before opening another pattern.';
        const scope = patternScope;
        const actor = user.id, site = pharmacyId, session = getSessionGeneration();
        const original = draftSnapshotRef.current;
        const current = () => isDialogCurrent() && scope === patternScopeRef.current && session === getSessionGeneration()
            && original === draftSnapshotRef.current && !postingBusyRef.current && !postSuccessDestinationRef.current;
        const needRecovery = 'Review the existing posting purchase or unresolved shift request first. Your current form was kept.';
        patternTransition.current = true;
        patternFormGeneration.current++;
        try {
            if (!await canLeavePatternDraft(actor, site, postingSurface, current)) return needRecovery;
            const seed = await shiftPostingPatterns.get(site, row.id);
            if (!await canLeavePatternDraft(actor, site, postingSurface, current) || !current()) return needRecovery;
            if (seed.pharmacyId !== site) return 'This pattern belongs to a different pharmacy. Your current form was kept.';
            if (recovery && recovery.baseline !== postingPurchaseDraftSignature(seed)) {
                return 'The pattern changed while you were signed out. Your saved inputs are still available to discard.';
            }
            const draftId = recovery?.draftId ?? idempotencyKey();
            const tiers = intersectNamedPatternAudience(pharmacyAudiences, seed.eligibleAudience);
            const { job, settings } = seed, pay = settings?.pay, audience = settings?.audience;
            const region = audience?.escalationRegion && regionalChoices.includes(audience.escalationRegion) ? audience.escalationRegion : '';
            const proposed = audience?.visibility || tiers[0] || '';
            const publicBlock = pharmacistAdvertisingMessage(selectedPharmacy, job.roleNeeded, 'PLATFORM');
            const anonymous = ['ORG_CHAIN', 'PLATFORM'].includes(proposed);
            const unavailable = !tiers.includes(proposed as VisibilityTier) || (proposed === 'REGION' && !region)
                || (proposed === 'PLATFORM' && Boolean(publicBlock)) || (audience?.postAnonymously === true && !anonymous);
            const auto = settings?.automaticEscalation;
            const autoIssue = auto ? (unavailable ? 'Choose a current starting audience first.'
                : namedPatternAutomaticIssue(tiers, proposed, region, publicBlock)) : '';
            const notices = [];
            if (unavailable) notices.push('The saved audience is no longer available. Choose who sees this shift first.');
            if (audience?.escalationRegion && !region) notices.push('The saved organisation region is no longer available.');
            if (autoIssue) notices.push(`Automatic widening was not restored. ${autoIssue}`);
            resetForm({ times: { startTime: '09:00', endTime: '17:00' } });
            namedPatternId.current = draftId;
            purchaseDraftRef.current = null;
            recoveredShiftRef.current = null;
            touchedRef.current = true;
            setPharmacyId(site);
            setPharmacyMenuVisible(false);
            setRoleNeeded(job.roleNeeded); setEmploymentType(job.employmentType);
            const templateKey = `${site}:${job.roleNeeded}`;
            setDescriptionTemplateAutoAppliedKey(templateKey); latestTemplateAppliedKeyRef.current = templateKey;
            setDescription(job.description);
            setWorkloadTags(normalizeWorkloadTags(skillsRegistry as any, job.workloadTags));
            setSupportOnShift(job.supportOnShift);
            setMustHave(normalizeShiftRequirements(skillsRegistry as any, job.mustHave));
            setNiceToHave(normalizeShiftRequirements(skillsRegistry as any, job.niceToHave));
            if (roleNeeded !== job.roleNeeded) recoverySoftwarePharmacy.current = site;
            setSingleUserOnly(job.singleUserOnly); setFlexibleTiming(job.flexibleTiming);
            const assign = (value: string | undefined, set: (value: string) => void) => { if (value !== undefined) set(value); };
            if (['LOCUM', 'CASUAL'].includes(job.employmentType)) {
                if (pay?.paymentPreference === 'ABN' || pay?.paymentPreference === 'TFN') setPaymentPreference(pay.paymentPreference);
                if (pay?.locumSuperIncluded !== undefined) setLocumSuperIncluded(pay.locumSuperIncluded);
                if (job.roleNeeded === 'PHARMACIST') {
                    const currentPharmacy = selectedPharmacy as PharmacyOption & Record<string, unknown>;
                    const defaultType = currentPharmacy.default_rate_type || currentPharmacy.defaultRateType;
                    const supportedType = (choice: unknown): choice is RateType =>
                        typeof choice === 'string' && ['FLEXIBLE', 'FIXED', 'PHARMACIST_PROVIDED'].includes(choice);
                    const editedFields = new Set<string>();
                    if (supportedType(pay?.rateType)) editedFields.add('rateType');
                    setRateType(supportedType(pay?.rateType) ? pay.rateType : supportedType(defaultType) ? defaultType : 'FLEXIBLE');
                    const fields = [
                        ['rateWeekday', 'rate_weekday', setRateWeekday], ['rateSaturday', 'rate_saturday', setRateSaturday],
                        ['rateSunday', 'rate_sunday', setRateSunday], ['ratePublicHoliday', 'rate_public_holiday', setRatePublicHoliday],
                        ['rateEarlyMorning', 'rate_early_morning', setRateEarlyMorning], ['rateLateNight', 'rate_late_night', setRateLateNight],
                    ] as const;
                    for (const [key, apiKey, set] of fields) {
                        const saved = pay?.[key];
                        if (saved !== undefined) editedFields.add(key);
                        set(saved ?? String(currentPharmacy[apiKey] ?? currentPharmacy[key] ?? ''));
                    }
                    manualRateEdits.current = { pharmacyId: site, fields: editedFields };
                    if (fields.some(([key]) => locumPharmacistRateError(job, pay?.[key]))) {
                        notices.push('A saved rate is below the current locum pharmacist minimum. Update it in Pay before posting.');
                    }
                } else assign(pay?.ownerBonus, setOwnerBonus);
            } else if (pay) {
                if (pay.ftptPayMode === 'ANNUAL' || pay.ftptPayMode === 'HOURLY') setFtptPayMode(pay.ftptPayMode);
                assign(pay.minHourly, setMinHourly); assign(pay.maxHourly, setMaxHourly);
                assign(pay.minAnnual, setMinAnnual); assign(pay.maxAnnual, setMaxAnnual); assign(pay.superPercent, setSuperPercent);
            }
            setInitialAudience(unavailable ? '' : proposed);
            setEscalationRegion(region);
            if (!unavailable) {
                setHideName(anonymous && audience?.postAnonymously === true);
                const reachedTiers = postingNoticeTiers(tiers, proposed);
                setNotifyPharmacyStaff(audience?.notifyPharmacyStaff === true);
                setNotifyFavoriteStaff(reachedTiers.some(tier => tier !== 'FULL_PART_TIME') && audience?.notifyFavoriteStaff === true);
                setNotifyChainMembers(reachedTiers.some(tier => canNotifyShiftChainMembers(tiers, tier)) && audience?.notifyChainMembers === true);
            }
            if (auto && !autoIssue) setEscalationPlan({ mode: 'auto', everyHours: auto.everyHours });
            setNamedPattern({ draftId, ownerScope: patternOwnerScope, seed, notice: notices.join(' ') });
            setActiveStep('details');
            return null;
        } finally {
            patternTransition.current = false;
        }
    };
    const resetNamedPatternToBlank = async () => {
        if (!namedPattern || !pharmacyId || user?.id == null || !postingSurface || patternTransition.current || namedWriteBlocked(true)) return;
        const session = getSessionGeneration();
        const current = () => patternScopeRef.current === patternScope && namedPatternId.current === namedPattern.draftId
            && getSessionGeneration() === session && !postingBusyRef.current;
        patternTransition.current = true;
        patternFormGeneration.current++;
        try {
            if (!await canLeavePatternDraft(user.id, pharmacyId, postingSurface, current, namedPattern.draftId) || !current()) {
                if (current()) setError('Review your existing posting request before starting blank.');
                return;
            }
            resetForm({ times: { startTime: '09:00', endTime: '17:00' } });
            purchaseDraftRef.current = null; touchedRef.current = false;
            setPharmacyId(pharmacyId); setActiveStep('details');
        } catch {
            if (current()) setError('Could not safely check the existing posting request. Your current form was kept.');
        } finally { patternTransition.current = false; }
    };
    const proprietorScope = JSON.stringify([surface.scopeKey, pharmacyId, manualOrigin, manualSession]);
    const activeProprietorScope = React.useRef(proprietorScope);
    activeProprietorScope.current = proprietorScope;
    const proprietorRequest = React.useRef<AbortController | null>(null);
    const proprietorReturn = React.useRef('');
    const wizardScroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
    const draftTop = React.useRef(0);
    const [proprietorRefresh, setProprietorRefresh] = useState<{ scope: string; busy?: boolean; note?: string }>({ scope: '' });
    const refreshProprietor = useCallback(async () => {
        if (!pharmacyId || activeProprietorScope.current !== proprietorScope) return;
        proprietorRequest.current?.abort();
        const request = new AbortController();
        proprietorRequest.current = request;
        const current = () => !request.signal.aborted && activeProprietorScope.current === proprietorScope
            && getSessionGeneration() === manualSession && getApiConfig().baseURL === manualOrigin;
        if (!current()) return;
        setProprietorRefresh({ scope: proprietorScope, busy: true });
        try {
            const row = await getPharmacyById(pharmacyId, request.signal);
            if (!current()) return;
            if (row.id !== pharmacyId || !row.public_pharmacist_advertising) throw new Error();
            const status = row.public_pharmacist_advertising;
            setPharmacies(items => items.map(item => item.id === pharmacyId
                ? { ...item, publicPharmacistAdvertising: status, canEdit: row.can_edit } : item));
            setProprietorRefresh({ scope: proprietorScope, note: status.ready ? 'Proprietor verified. You can continue with this shift.' : 'Verification is still incomplete. Your draft is unchanged.' });
        } catch {
            if (current()) setProprietorRefresh({ scope: proprietorScope, note: 'Could not refresh verification. Try again or check Pharmacy details.' });
        }
    }, [pharmacyId, proprietorScope, manualOrigin, manualSession]);
    useEffect(() => () => proprietorRequest.current?.abort(), [proprietorScope]);
    useFocusEffect(useCallback(() => {
        if (proprietorReturn.current !== proprietorScope) return;
        proprietorReturn.current = '';
        void refreshProprietor();
    }, [proprietorScope, refreshProprietor]));
    const publicAudience = initialAudience === 'PLATFORM';
    const widensToPublic = initialAudience !== '' && !publicAudience && allowedVis.includes('PLATFORM')
        && (escalationPlan.mode === 'auto' || (escalationPlan.mode === 'custom' && Boolean(escalationDates.platform)));
    const proprietorMessage = !isPrivateBooking && selectedPharmacy && (publicAudience || widensToPublic)
        ? pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, 'PLATFORM') : null;
    const listedPharmacy = selectedPharmacy as (PharmacyOption & {
        publicPharmacistAdvertising?: { ready: boolean }; public_pharmacist_advertising?: { ready: boolean };
    }) | undefined;
    const listedStatus = listedPharmacy?.publicPharmacistAdvertising ?? listedPharmacy?.public_pharmacist_advertising;
    const knownProprietorBlock = Boolean(!editingId && publicAudience && proprietorMessage && listedStatus?.ready === false);
    const refreshStatus = proprietorRefresh.scope === proprietorScope ? proprietorRefresh : null;
    const openProprietorDetails = () => {
        if (!pharmacyId || !postingSessionIsCurrent() || activeProprietorScope.current !== proprietorScope
            || (surface.persona !== 'owner' && surface.persona !== 'organization' && surface.persona !== 'admin')
            || (surface.persona === 'admin' && surface.scopedPharmacyId !== pharmacyId)) return;
        proprietorReturn.current = proprietorScope;
        router.push(`/${surface.persona}/pharmacies/${pharmacyId}` as any);
    };
    const proprietorNotice = proprietorMessage ? <View style={{ borderColor: colors.border, borderWidth: 1, borderRadius: radius.control, padding: space.sm, gap: space.xs }}>
        <Text accessibilityRole="header" variant="titleSmall">{publicAudience
            ? 'Verify this pharmacy’s proprietor to post publicly' : 'Verify this pharmacy’s proprietor before widening to Public'}</Text>
        <Text accessibilityLiveRegion="polite">{proprietorMessage}</Text>
        <Button onPress={openProprietorDetails}>Open pharmacy details</Button>
        <Button disabled={refreshStatus?.busy} onPress={() => void refreshProprietor()}>Check verification status</Button>
        {!editingId && (!freshDraft || namedPattern) && <Button onPress={() => wizardScroll.current?.scrollTo({ y: draftTop.current, animated: false })}>Go to private draft tools</Button>}
        <Text>{publicAudience ? 'Keep working here or save a private draft.'
            : 'You can start with your selected audience; the shift can’t reach Public until verification is complete.'} If you can’t edit this pharmacy, ask its owner or admin to verify.</Text>
        {!!refreshStatus?.note && <Text accessibilityLiveRegion="polite">{refreshStatus.note}</Text>}
    </View> : refreshStatus?.note && roleNeeded === 'PHARMACIST' && (publicAudience || widensToPublic) && !isPrivateBooking
        ? <Text accessibilityLiveRegion="polite">{refreshStatus.note}</Text> : null;

    const reviewPurchase=async()=>{
        if (knownProprietorBlock) { setError('Verify this pharmacy’s proprietor before reviewing the purchase.'); return; }
        if (privateDraftWriteRef.current) { setError('Retry the earlier private draft save before reviewing this posting.'); return; }
        if (!postingSessionIsCurrent() || (historyKey !== null && (!historyActionIsCurrent() || activeStep !== 'review')) || namedScopeChanged || patternTransition.current || namedPatternId.current !== (freshDraft?.draftId ?? null) || namedWriteBlocked() || !ensurePatternReview()) return;
        const validation=validateShiftPostingDraft(postingDraft());if(validation){setError(validation);return;}
        const controller=purchaseRecovery.controller;if(!controller){setError('Choose an authorized pharmacy workspace before reviewing this posting purchase.');return;}
        const scope=postingScopeRef.current;
        try {
            const legacy=user?.id!=null?await mobilePendingIntentStore(manualOrigin,user.id,'shift.create').load():null;
            if(!postingSessionIsCurrent()||postingScopeRef.current!==scope||!controller.canAct()||namedWriteBlocked()||(historyKey!==null&&!historyActionIsCurrent()))return;
            if(historyCurrent&&legacy&&legacy.key!==freshDraft?.draftId){setError('Review your earlier shift request before continuing.');return;}
            if(legacy&&!(legacy as typeof legacy & {rejected?:boolean}).rejected){setError('Recover the earlier shift request before reviewing a new posting purchase.');return;}
            if (requiresAutomaticReview && !ensurePatternReview()) return;
            if (liveManualWideningProblem.current) { setError(liveManualWideningProblem.current); return; }
            if (!requiresAutomaticReview && !ordinaryWideningIsCurrent()) return;
            await controller.review(postingDraft(),buildPostingPurchasePayload(postingDraft()),formSignature,purchaseDraftRef.current);
        } catch(cause) {
            if(postingSessionIsCurrent()&&postingScopeRef.current===scope&&controller.canAct())setError(cause instanceof Error?cause.message:'The saved shift request could not be checked. Keep your form and try again.');
        }
    };
    const startNewPurchasePosting=async()=>{
      const selected=purchaseRecovery.view.purchase,controller=purchaseRecovery.controller;
      if(!selected||!controller||namedWriteBlocked()||(historyKey!==null&&!historyActionIsCurrent()))return;
      if(await controller.startAnother(postingPurchaseSelection(selected))){
        if (historyKey !== null) { if (historyActionIsCurrent()) router.back(); return; }
        purchaseDraftRef.current=null;resetForm();recoveredShiftRef.current=null;postSuccessDestinationRef.current=null;setError('');setToast('');
        router.setParams({posting_purchase_id:undefined,posting_checkout:undefined});
      }
    };

    const restoreSavedDraft = async (row: PrivatePostingDraft) => {
        if (historyKey !== null || row.pharmacy_id !== pharmacyId || editingId || user?.id == null || !hasAccess || patternTransition.current || namedPatternId.current) return false;
        const snapshot = draftSnapshotRef.current;
        const scope = postingScopeRef.current;
        const generation = patternFormGeneration.current;
        const oldPatternScope = patternScope;
        const store = mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user?.id, 'shift.create');
        const intent = await store.load();
        if (!postingSessionIsCurrent() || postingScopeRef.current !== scope || patternScopeRef.current !== oldPatternScope
            || patternFormGeneration.current !== generation || patternTransition.current || namedPatternId.current
            || draftSnapshotRef.current !== snapshot || postingBusyRef.current || !hasCapability('MANAGE_ROSTER', row.pharmacy_id)) return false;
        if (intent && !(intent as typeof intent & { rejected?: boolean }).rejected) {
            throw new Error('Recover your previous post before loading another draft. Your current form has been kept.');
        }
        const dates = row.payload.escalationDates || {};
        const relative = privatePostingAutomaticWidening(row.payload.automaticWidening);
        if (row.payload.automaticWidening !== undefined && (!relative || Object.keys(dates).length
            || isPrivateShiftBooking(row.payload.dedicatedUserId ?? params.dedicated_user))) {
            throw new Error('This draft has conflicting or invalid widening times. Your current form has been kept.');
        }
        purchaseDraftRef.current=row;
        applyDraftInputs(row.payload, relative ? { mode: 'auto', everyHours: relative.everyHours }
            : { mode: Object.values(dates).some(Boolean) ? 'custom' : 'off', everyHours: 24 }, row.id);
        return true;
    };

    const applyDraftInputs = (payload: PrivatePostingDraft['payload'], plan: ShiftEscalationPlan, relativeId: string | null) => {
        const dates = payload.escalationDates || {};
        const relative = plan.mode === 'auto';
        touchedRef.current = true;
        manualRateEdits.current = { pharmacyId, fields: new Set(['rateType', 'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning', 'rateLateNight']) };
        recoverySoftwarePharmacy.current = Number(pharmacyId);
        const restoredAudience = payload.visibility || '';
        const supportedAudience = !relative || allowedVis.includes(restoredAudience as VisibilityTier) ? restoredAudience : '';
        recoveryAudience.current = supportedAudience;
        setDescriptionTemplateAutoAppliedKey(`${pharmacyId}:${payload.roleNeeded}`);
        latestTemplateAppliedKeyRef.current = `${pharmacyId}:${payload.roleNeeded}`;
        previousRateOccurrences.current = expandShiftDraftSlots(payload.slots || []);
        restorePrivatePostingDraft(payload, {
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
            flexibleTiming: setFlexibleTiming, visibility: () => setInitialAudience(supportedAudience), escalationRegion: setEscalationRegion, postAnonymously: setHideName,
        });
        if (relative && !supportedAudience) setInitialAudience('');
        setDraftNoticesClearedOnMove(false);
        setRejectedManualWidening(null);
        setWideningPharmacyReview(false);
        // A saved interval is a form input, not the old calculation or its approval.
        // Invalidate callbacks from the previous Review before showing the restored form.
        livePatternReviewKey.current = '';
        livePatternApprovalKey.current = '';
        liveOrdinaryWideningKey.current = '';
        setPatternSchedule(null);
        setPatternApproval('');
        setRestoredRelativeDraftId(relative ? relativeId : null);
        loadedWidening.current = null;
        setEscalationDates(relative ? {} : { locum_casual: dates.LOCUM_CASUAL || '', owner_chain: dates.OWNER_CHAIN || '', region: dates.REGION || '', org_chain: dates.ORG_CHAIN || '', platform: dates.PLATFORM || '' });
        setEscalationPlan(plan);
        setActiveStep('details');
    };

    const recoveredShiftRef = React.useRef<{ id: number; scope: string; payload: Record<string, unknown> } | null>(null);
    if (recoveredShiftRef.current?.scope !== postingScopeRef.current) recoveredShiftRef.current = null;

    const expiryScope = JSON.stringify([roleEditScope, paramsKey, manualOrigin, user?.role]);
    const expiryEligible = Boolean(user?.id && postingSurface && hasAccess && surface.ready !== false
        && !isEmbedded && !isPrivateBooking && purchaseRecovery.locator.kind === 'none');
    const retainedPosting = expiryEligible && user?.id != null
        ? readExpiredForm<ExpiredPostingInputs>(user.id, expiryScope) : undefined;
    const expiredPosting = retainedPosting && hasCapability('MANAGE_ROSTER', retainedPosting.site) ? retainedPosting : undefined;
    const [resumingPosting, setResumingPosting] = useState(false);
    const resumeLock = React.useRef(false);
    const [, redrawExpiryForm] = useState(0);
    const expiryLive = React.useRef({ scope: expiryScope, eligible: expiryEligible, hasCapability });
    expiryLive.current = { scope: expiryScope, eligible: expiryEligible, hasCapability };
    const captureExpiredPosting = React.useRef<() => { scope: string; inputs: ExpiredPostingInputs; returnTo: string } | undefined>(() => undefined);
    captureExpiredPosting.current = () => {
        if (!expiryEligible || user?.id == null) return;
        if ((!touchedRef.current && !privateDraftWriteRef.current) || resumeLock.current || !selectedPharmacy || !pharmacyId || loading || hydrating || patternTransition.current
            || !expiryLive.current.hasCapability('MANAGE_ROSTER', pharmacyId)
            || !postingSessionIsCurrent() || postingBusyRef.current || postSuccessDestinationRef.current
            || namedWriteBlocked() || purchaseLive.current.view.busy || purchaseLive.current.view.hasRecovery
            || purchaseLive.current.view.hasPendingRequest || purchaseLive.current.view.purchase
            || purchaseLive.current.controller?.getState().busy) return;
        const base = editRecoveryBase.current;
        const seed = namedPattern?.seed ?? historyDraft?.seed;
        if (editingId && (base?.scope !== wideningNoticeAuthorizationScope(roleEditScope) || base.site !== pharmacyId)) return;
        if (historyKey !== null && !historyCurrent) return;
        const draft = postingDraft();
        const saved = purchaseDraftRef.current;
        const payload = capturePrivatePostingDraft(draft);
        payload.dedicatedUserId = null;
        if (escalationPlan.mode !== 'custom') payload.escalationDates = {};
        const inputs: ExpiredPostingInputs = {
            site: pharmacyId, payload, step: activeStep, plan: escalationPlan,
            notices: draft.wideningNoticeEdits,
            baseline: seed ? postingPurchaseDraftSignature(seed) : editingId ? base?.signature : undefined,
            named: namedPattern ? { id: namedPattern.seed.id, pharmacyId, name: namedPattern.seed.name,
                revision: namedPattern.seed.revision } : undefined,
            saved: saved ? { id: saved.id, revision: saved.revision } : undefined,
            draftWrite: !namedPattern && historyKey === null ? privateDraftWriteRef.current ?? undefined : undefined,
            timetable: { date: slotDate, start: slotStart, end: slotEnd, recurring: slotRecurring,
                recurringDays: slotRecurringDays, recurringEnd: slotRecurringEnd, selectedDates, selectedDateTimes },
        };
        const scopedAdmin = postingSurface === 'admin' && surface.scopedPharmacyId === pharmacyId;
        const path = scopedAdmin ? `/admin/${pharmacyId}/post-shift` : `/${postingSurface}/post-shift`;
        const query = new URLSearchParams();
        const recoveryQueryKeys = new Set(['edit','pharmacyId','pharmacy_id','pharmacy','copyFromShiftId','dates','slot_dates','date','slot_date','role_needed','role','start_time','start','end_time','end','visibility','employment_type','embedded']);
        for (const [key, value] of Object.entries(params)) {
            if (!recoveryQueryKeys.has(key) || value === undefined || (scopedAdmin && key === 'pharmacyId')) continue;
            for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
        }
        return { scope: expiryScope, inputs, returnTo: query.toString() ? `${path}?${query}` : path };
    };
    useFocusEffect(useCallback(() => {
        if (expiryEligible) return watchExpiredForm(() => captureExpiredPosting.current());
    }, [expiryEligible]));

    const discardExpiredPosting = () => {
        if (user?.id == null) return;
        readExpiredForm(user.id, expiryScope, true);
        redrawExpiryForm(value => value + 1);
        setError('');
    };

    const resumeExpiredPosting = async () => {
        if (!expiredPosting || !postingSurface || user?.id == null || hydrating || loading || resumeLock.current) return;
        const actor = user.id;
        const form = expiredPosting;
        const session = getSessionGeneration();
        const initialInputs = draftSnapshotRef.current;
        const screenScope = postingScopeRef.current;
        const valid = () => postingScopeRef.current === screenScope && expiryLive.current.scope === expiryScope && expiryLive.current.eligible
            && getSessionGeneration() === session && postingSessionIsCurrent() && !postingBusyRef.current
            && !postSuccessDestinationRef.current && expiryLive.current.hasCapability('MANAGE_ROSTER', form.site)
            && readExpiredForm(actor, expiryScope) === form;
        const current = () => valid() && draftSnapshotRef.current === initialInputs;
        if (!current() || !pharmacies.some(site => site.id === form.site)
            || (surface.scopedPharmacyId != null && surface.scopedPharmacyId !== form.site)) return;
        const base = editRecoveryBase.current;
        if ((editingId && (base?.scope !== wideningNoticeAuthorizationScope(roleEditScope) || base.site !== form.site
            || base.signature !== form.baseline))
            || (historyKey !== null && (!historyCurrent || postingPurchaseDraftSignature(historyDraft?.seed) !== form.baseline))) {
            setError('The shift or source changed while you were signed out. Review the current form or discard the saved inputs.');
            return;
        }
        if (pharmacyId !== form.site) {
            setPharmacyId(form.site);
            setError('The original pharmacy is selected. Resume saved inputs again when it has loaded.');
            return;
        }
        resumeLock.current = true;
        setResumingPosting(true);
        try {
            if (!editingId && !await canLeavePatternDraft(actor, form.site, postingSurface, current)) {
                if (current()) setError('Review the earlier posting purchase or request before resuming saved inputs.');
                return;
            }
            if (form.draftWrite && (editingId || form.named || historyKey !== null)) return;
            let saved: PrivatePostingDraft | null = null;
            try {
                saved = await inspectPrivateDraftRecovery(form.site, form.saved, form.draftWrite, privatePostingDrafts.get,
                    (a, b) => postingPurchaseDraftSignature(a) === postingPurchaseDraftSignature(b));
            } catch (cause) {
                if (current()) setError(cause instanceof Error ? cause.message : 'The private draft could not be verified.');
                return;
            }
            if ((form.saved || form.draftWrite) && !await canLeavePatternDraft(actor, form.site, postingSurface, current)) return;
            if (!current()) return;
            if (form.named && form.baseline) {
                const problem = await applyPostingPattern(form.named, current, { baseline: form.baseline, draftId: saved?.id });
                if (!valid()) return;
                if (problem) { setError(problem); return; }
            }
            purchaseDraftRef.current = saved;
            privateDraftWriteRef.current = form.draftWrite ?? null;
            notifyPrivateDraftWrite();
            applyDraftInputs(form.payload, form.plan, saved?.id ?? null);
            if (editingId && form.notices && editableNotices && editNoticeControlIsCurrent()) {
                const edits = form.notices;
                setNoticeEditor(current => current?.scope === currentNoticeAuthorization && current.pharmacyId === form.site
                    ? { ...current, edits } : current);
            }
            const time = form.timetable;
            setSlotDate(time.date); setSlotStart(time.start); setSlotEnd(time.end);
            setSlotRecurring(time.recurring); setSlotRecurringDays(time.recurringDays); setSlotRecurringEnd(time.recurringEnd);
            setSelectedDates(time.selectedDates); setSelectedDateTimes(time.selectedDateTimes);
            setCalendarMonthAnchor(new Date(`${time.selectedDates[0] || time.date}T00:00:00`));
            setActiveStep(form.step);
            discardExpiredPosting();
        } catch {
            if (valid()) setError('Saved inputs are still available. Try resuming again.');
        } finally {
            resumeLock.current = false;
            if (expiryLive.current.scope === expiryScope && getSessionGeneration() === session) setResumingPosting(false);
        }
    };


    const anotherPost = async () => {
        if (historyKey !== null || editingId || user?.id == null || !hasAccess || postingBusyRef.current || resettingPostRef.current || namedWriteBlocked(true)) return;
        const store = mobilePendingIntentStore(getApiConfig?.()?.baseURL ?? '', user.id, 'shift.create');
        const actionScope = `${surface.scopeKey}:${editingId ?? 'new'}`;
        const snapshot = JSON.stringify(draftSnapshot);
        const generation = patternFormGeneration.current;
        const actionPattern = namedPattern?.draftId ?? null;
        const session = getSessionGeneration();
        const current = () => postingScopeRef.current === actionScope && patternScopeRef.current === patternScope
            && getSessionGeneration() === session && patternFormGeneration.current === generation
            && !patternTransition.current && namedPatternId.current === actionPattern
            && draftSnapshotRef.current === snapshot && !postingBusyRef.current && !namedWriteBlocked(true);
        if (!current()) return;
        const canReset = () => current() && !purchaseLive.current.view.busy
            && !purchaseLive.current.view.hasRecovery && purchaseLive.current.locator.kind === 'none';
        if (!canReset()) { setError('Review the saved posting purchase before starting another post.'); return; }
        const reset = () => {
            if (!canReset()) return;
            patternFormGeneration.current++;
            touchedRef.current = false;
            purchaseDraftRef.current = null;
            resetForm(); recoveredShiftRef.current = null; postSuccessDestinationRef.current = null;
            setActiveStep('details'); setError(''); setToast('');
        };
        let intent;
        try { intent = await store.load(); } catch {
            if (!current()) return;
            Alert.alert('Review your shifts', 'Review your posted shifts first, then confirm to clear the unreadable saved request.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Confirm', onPress: () => { if (canReset() && !resettingPostRef.current) void store.recoverCorruptAfterReview()
                    .then(() => { if (current()) setError(''); }).catch(() => { if (current()) setError('Unable to clear the saved request.'); }); } },
            ]);
            return;
        }
        if (!canReset() || resettingPostRef.current) return;
        if (actionPattern && intent && intent.key !== actionPattern) {setError('Review your earlier posting request before starting another.');return;}
        if (intent && !intent.resultId && !(intent as typeof intent & { rejected?: boolean }).rejected) { setError('Recover the previous shift before posting another.'); return; }
        const discard = async () => {
            if (!canReset() || resettingPostRef.current) return;
            resettingPostRef.current = true;
            try {
                if (intent) await store.clear(intent.key);
                reset();
            } catch {
                if (current()) setError('Unable to clear the saved request. Your form was kept.');
            } finally { resettingPostRef.current = false; }
        };
        const recoveringEdit = Boolean(intent?.resultId && (intent as typeof intent & { recovery?: boolean }).recovery);
        if (recoveringEdit || touchedRef.current || unsaved.isDirty) {
            Alert.alert('Discard unsaved changes?', recoveringEdit
                ? 'The shift was posted, but your changes were not saved.'
                : 'This clears the current form. Saved drafts and published shifts will not change.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: () => void discard() },
            ]);
            return;
        }
        await discard();
    };

    const handleSubmit = async () => {
        if (privateDraftWriteRef.current) { setError('Retry the earlier private draft save before posting.'); return; }
        const callbackScope = `${surface.scopeKey}:${editingId ?? 'new'}`;
        const namedDraftId = freshDraft?.draftId ?? null;
        if (!postingSessionIsCurrent() || (historyKey !== null && (!historyActionIsCurrent() || activeStep !== 'review')) || postingScopeRef.current !== callbackScope || namedScopeChanged || patternTransition.current || namedPatternId.current !== namedDraftId || namedWriteBlocked()) return;
        // State alone cannot prevent two taps before React renders the loading flag.
        // A second create POST may publish a duplicate shift, so lock synchronously.
        if (postingBusyRef.current || resettingPostRef.current || postSuccessDestinationRef.current || !hasAccess || hydrating || purchaseRecovery.view.busy) return;
        if(!editingId&&(purchaseRecovery.view.hasRecovery||purchaseRecovery.locator.kind!=='none')) {await purchaseRecovery.controller?.refresh();return;}
        if (knownProprietorBlock || !ensurePatternReview()) return;
        setError('');
        const scope = postingScopeRef.current;
        const reviewedScope = patternScope;
        const stillCurrent = () => scope === postingScopeRef.current && postingSessionIsCurrent()
            && historyActionIsCurrent() && (!namedDraftId || (patternScopeRef.current === reviewedScope && namedPatternId.current === namedDraftId));
        postingBusyRef.current = true;
        setLoading(true);
        try {
            const draft = postingDraft();
            const store = !editingId && user?.id != null
                ? mobilePendingIntentStore(manualOrigin, user.id, 'shift.create', namedDraftId ? () => namedDraftId : undefined) : null;
            let pending = store ? await store.load() : null;
            if (!stillCurrent()) return;
            if (namedDraftId && pending && pending.key !== namedDraftId) {
                setError('Review the earlier shift request before posting this draft. No other draft was changed.'); return;
            }
            if (namedDraftId && postingSurface && user?.id != null && pharmacyId) {
                const retained = await inspectMobilePostingPurchase({environment:manualOrigin,userId:user.id,
                    pharmacyId,surface:postingSurface,platform:'mobile'});
                if (!stillCurrent()) return;
                if (retained.pending || retained.purchaseId || retained.draftWrite) {
                    setError('Review the existing posting purchase before posting this draft.'); return;
                }
            }
            const recovery = pending as (typeof pending & { recovery?: boolean; pendingEdit?: Record<string, unknown> | null });
            if (pending?.resultId && store && !recovery?.recovery) {
                await store.clear(pending.key);
                if (!stillCurrent()) return;
                pending = null;
            }
            // Never interpret an earlier issued widening request using a different pharmacy's draft.
            // Its exact stored request remains available at the original pharmacy.
            const earlierPost = pending?.exactPayload ?? recoveredShiftRef.current?.payload;
            const earlierPharmacy = Number(earlierPost?.pharmacy);
            if (earlierPharmacy > 0 && earlierPharmacy !== Number(pharmacyId)
                && (wideningPharmacyReview || hasWideningTimes
                    || Object.entries(earlierPost ?? {}).some(([field, value]) => field.startsWith('escalate_to_') && Boolean(value)))) {
                setError('Switch back to the pharmacy on your earlier shift to recover its widening times. Nothing was changed.');
                return;
            }
            if (liveManualWideningProblem.current && (!pending || pending.resultId)) {
                setError(liveManualWideningProblem.current); return;
            }
            if ((!pending || pending.resultId) && !requiresAutomaticReview && !ordinaryWideningIsCurrent()) return;
            const recoveredWideningProblem = () => liveManualWideningProblem.current
                || ((requiresAutomaticReview ? livePatternApprovalKey.current !== patternReviewKey
                    : liveOrdinaryWideningKey.current !== ordinaryWideningKey)
                    ? 'Widening changed. Review the latest times before continuing.' : '');
            const maySendRecoveredEdit = () => {
                const problem = recoveredWideningProblem();
                if (!problem) return true;
                setError('Your earlier post is saved. ' + problem);
                return false;
            };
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
                if (!maySendRecoveredEdit()) return;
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
                if (requiresAutomaticReview && !ensurePatternReview()) return;
                if (liveManualWideningProblem.current) { setError(liveManualWideningProblem.current); return; }
                if (!requiresAutomaticReview && !ordinaryWideningIsCurrent()) return;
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
                if (!stillCurrent() || !maySendRecoveredEdit()) return;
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
                if (requiresAutomaticReview && !ensurePatternReview()) return;
                const pendingMatches = (intent: Awaited<ReturnType<typeof store.acquire>>, existing: boolean) =>
                    existing ? pending?.key === intent.key : !pending;
                const startCreate = (intent: Awaited<ReturnType<typeof store.acquire>>, existing: boolean) => {
                    if (!stillCurrent()) return;
                    if (!pendingMatches(intent, existing)) {
                        setError('A posting request changed. Review the earlier request before continuing.'); return;
                    }
                    if (namedDraftId && intent.key !== namedDraftId) {
                        setError('Review the earlier shift request before posting this draft. No other draft was changed.'); return;
                    }
                    if ((intent as typeof intent & { rejected?: boolean }).rejected) {
                        setError('Start another post before submitting again.'); return;
                    }
                    if (intent.resultId || (requiresAutomaticReview && livePatternApprovalKey.current !== patternReviewKey)) return;
                    if (!existing && liveManualWideningProblem.current) { setError(liveManualWideningProblem.current); return; }
                    if (!existing && !requiresAutomaticReview && !ordinaryWideningIsCurrent()) return;
                    let request: ReturnType<typeof createOwnerShiftService>;
                    try { request = createOwnerShiftService(intent.exactPayload, intent.key); }
                    catch (error) { request = Promise.reject(error); }
                    // Transport may reject before acquisition releases its storage lock.
                    void request.catch(() => {});
                    return { request };
                };
                const { intent, existing, started } = await store.acquireForDispatch(payload, startCreate);
                if (!stillCurrent() || !pendingMatches(intent, existing)) return;
                if (namedDraftId && intent.key !== namedDraftId) return;
                let resultId = intent.resultId;
                if (!resultId) {
                    if (!started) return;
                    let result;
                    try { result = await started.request; }
                    catch (error) { if (stillCurrent() && isTerminalIntentError?.(error)) await store.reject(intent.key); throw error; }
                    if (!stillCurrent()) return;
                    if (existing) {
                        const validation = recoveredWideningProblem() || validateShiftPostingDraft(draft);
                        const edit = validation ? null : buildShiftPostingPayload({ ...draft, editingShiftId: result.id, slotsModified: true, ratesModified: true });
                        const changes = edit && Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(intent.exactPayload[key])));
                        await store.saveRecovery(intent.key, result.id, changes);
                    } else await store.settle(intent.key, result.id);
                    resultId = result.id;
                }
                if (!stillCurrent()) return;
                if (existing) {
                    recoveredShiftRef.current = { id: resultId, scope, payload: intent.exactPayload };
                    if (!maySendRecoveredEdit()) return;
                    const validation = validateShiftPostingDraft(draft);
                    if (validation) { setError(validation); return; }
                    const edit = buildShiftPostingPayload({ ...draft, editingShiftId: resultId, slotsModified: true, ratesModified: true });
                    const changes = Object.fromEntries(Object.entries(edit).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(intent.exactPayload[key])));
                    await store.saveRecovery(intent.key, resultId, changes);
                    if (!stillCurrent() || !maySendRecoveredEdit()) return;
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
                const refusal = publicAudience && !isPrivateBooking && refusedPublicPharmacistAdvertising(e);
                if (refusal) {
                    if (activeProprietorScope.current === proprietorScope) {
                        proprietorRequest.current?.abort();
                        setPharmacies(items => items.map(item => item.id === pharmacyId
                            ? { ...item, publicPharmacistAdvertising: refusal } : item));
                        setProprietorRefresh({ scope: proprietorScope });
                    }
                    return;
                }
                setError(e instanceof ApiError ? e.message : (e?.response?.data?.detail || 'Unable to save shift'));
            }
        } finally {
            postingBusyRef.current = false;
            if (stillCurrent()) setLoading(false);
        }
    };

    const dismissToast = () => {
        if (!historyActionIsCurrent()) return;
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
                        setPharmacyMenuVisible={freshDraft ? () => {} : setPharmacyMenuVisible}
                        pharmacies={freshDraft && selectedPharmacy ? [selectedPharmacy] : pharmacies}
                        pharmacyId={pharmacyId}
                        setPharmacyId={freshDraft ? () => {} : edited(chooseDraftPharmacy)}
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
                        namedPattern={Boolean(namedPattern)}
                        escalationPlan={escalationPlan}
                        setEscalationPlan={edited(setEscalationPlan)}
                        canPostAnonymously={canPostAnonymously}
                        hideName={hideName}
                        setHideName={edited(setHideName)}
                        allowedVis={allowedVis}
                        regionalChoices={regionalChoices} escalationRegion={escalationRegion} setEscalationRegion={edited(setEscalationRegion)}
                        proprietorNotice={proprietorNotice}
                        initialAudience={initialAudience}
                        setInitialAudience={edited(setInitialAudience)}
                        noticeResetOnPharmacyMove={noticeResetOnPharmacyMove ? 'edit'
                            : !editingId && !isPrivateBooking && selectedPharmacy && draftNoticesClearedOnMove ? 'new' : undefined}
                        notifyPharmacyStaff={noticeValue('notifyPharmacyStaff', notifyPharmacyStaff)}
                        showNotifyPharmacyStaff={showNotifyPharmacyStaff}
                        setNotifyPharmacyStaff={noticeSetter('notifyPharmacyStaff', setNotifyPharmacyStaff)}
                        notifyFavoriteStaff={noticeValue('notifyFavoriteStaff', notifyFavoriteStaff)}
                        showNotifyFavoriteStaff={showNotifyFavoriteStaff}
                        setNotifyFavoriteStaff={noticeSetter('notifyFavoriteStaff', setNotifyFavoriteStaff)}
                        notifyChainMembers={noticeValue('notifyChainMembers', notifyChainMembers)}
                        showNotifyChainMembers={showNotifyChainMembers}
                        setNotifyChainMembers={noticeSetter('notifyChainMembers', setNotifyChainMembers)}
                        escalationDates={escalationDates}
                        setEscalationDates={edited(setEscalationDates)}
                        pharmacyTimeZone={manualTimeZone}
                        setEscalationPicker={choice => openManualPicker(setEscalationPicker, choice)}
                        setEscalationTimePicker={choice => openManualPicker(setEscalationTimePicker, choice)}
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
                        {proprietorNotice}
                        <Text style={styles.helper} accessibilityRole="text">
                            This is how your shift appears on the job board. Go back to change anything.
                        </Text>
                        <NativeShiftBoardPreview shift={buildShiftPostingPreview(postingDraft(), selectedPharmacy) as any} />
                        {!!patternReviewProblem && <View>
                            <HelperText type="error" accessibilityLiveRegion="polite">{patternReviewProblem}</HelperText>
                            <Button onPress={() => { if (postingSessionIsCurrent()) setActiveStep('visibility'); }}>Review audience settings</Button>
                        </View>}
                        {!!manualWideningProblem && <HelperText type="error" accessibilityLiveRegion="polite">{manualWideningProblem}</HelperText>}
                        {requiresAutomaticReview && patternDates && Object.keys(patternDates).length > 0 && <View style={{ gap: space.xs }}>
                            <Text variant="titleMedium">Review automatic widening</Text>
                            <Text>Starts with: {reviewAudienceLabel[initialAudience] || initialAudience}</Text>
                            {!!validRegion && (initialAudience === 'REGION' || Boolean(patternDates.REGION))
                                && <Text>Organisation region: {validRegion}</Text>}
                            {patternTimesReadable ? <>
                                <Text>Times are shown in this pharmacy’s local time.</Text>
                                {patternLocalTimes.map(({ tier, label }) => <Text key={tier}>{reviewAudienceLabel[tier] || tier}: {label}</Text>)}
                                <Button mode={patternReviewApproved ? 'outlined' : 'contained'} disabled={patternReviewApproved}
                                    onPress={() => {
                                        if (livePatternReviewKey.current !== patternReviewKey) return;
                                        setPatternApproval(patternReviewKey); setError('');
                                    }}>
                                    {patternReviewApproved ? 'Widening times confirmed' : 'Confirm widening times'}
                                </Button>
                            </> : <HelperText type="error" accessibilityLiveRegion="polite">{patternTimezoneMessage}</HelperText>}
                        </View>}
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

    if (historyKey !== null && !historyCurrent) {
        const failure = historyFailure?.scope === historyScope ? historyFailure : null;
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                {failure ? <ContentState kind="error" title="Could not copy this shift" description={failure.text}
                    actionLabel={failure.retry ? 'Try again' : 'Go back'}
                    onAction={failure.retry ? () => setHistoryRetry(value => value + 1) : () => router.back()} />
                    : <ContentState kind="loading" title="Opening a new draft…" />}
            </SafeAreaView>
        );
    }

    if (!surface.ready) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState kind="loading" title="Opening your pharmacy workspace…" />
            </SafeAreaView>
        );
    }

    if (!hasAccess || loadError?.kind === 'access') {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="forbidden"
                    title="No access"
                    description={loadError?.kind === 'access' ? loadError.message : "You don’t have permission to post shifts in this workspace. If you think this is a mistake, contact the pharmacy’s owner or admin."}
                    actionLabel="Go back"
                    onAction={() => {
                        if (router.canGoBack?.()) router.back();
                        else router.replace(surface.persona === 'admin' ? '/admin' : surface.persona === 'organization'
                            ? '/organization/dashboard' : surface.persona === 'owner' ? '/owner/dashboard' : '/');
                    }}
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

    if (namedScopeChanged) return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <ContentState kind="loading" title="Switching pharmacy workspace…" />
        </SafeAreaView>
    );

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView ref={wizardScroll} contentContainerStyle={[styles.content, isEmbedded && styles.contentEmbedded]} style={{ flex: 1 }} pointerEvents={hydrating ? 'none' : 'auto'}>
                {!isEmbedded ? (
                    <>
                        <Text variant="headlineMedium" style={[styles.title, { marginTop: space.md }]}>
                            {editingId ? 'Edit shift' : 'Post a shift'}
                        </Text>
                        <Text variant="bodyMedium" style={styles.subtitle}>
                            Add the role, times and pay to post your shift.
                        </Text>
                    </>
                ) : null}

                {expiredPosting && <View>
                    <Text accessibilityLiveRegion="polite">You have unsaved shift inputs from before sign-in.</Text>
                    <Button disabled={resumingPosting} onPress={() => { void resumeExpiredPosting(); }}>Resume saved inputs</Button>
                    <Button disabled={resumingPosting} onPress={discardExpiredPosting}>Discard saved inputs</Button>
                </View>}

                {((!editingId && pharmacyId && (!freshDraft || namedPattern)) || (canUsePatterns && selectedPharmacy)) ? <View onLayout={event => { draftTop.current = event.nativeEvent.layout.y; }} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, padding: space.sm }}>
                <Text variant="titleSmall">Drafts & patterns</Text>
                {!editingId && pharmacyId && (!freshDraft || namedPattern) && <PrivatePostingDrafts key={JSON.stringify([user?.id, surface.scopeKey, pharmacyId, namedPattern?.draftId, getSessionGeneration(), getApiConfig().baseURL])}
                    pharmacyId={Number(pharmacyId)} draft={postingDraft} onRestore={restoreSavedDraft} selectedDraftRef={!namedPattern ? purchaseDraftRef : undefined}
                    pendingWriteRef={!namedPattern ? privateDraftWriteRef : undefined} onPendingWriteChange={notifyPrivateDraftWrite}
                    freshDraftId={namedPattern?.draftId} latestFreshDraft={purchaseDraftRef.current}
                    automaticWideningHours={escalationPlan.mode === 'auto' && !isPrivateBooking ? escalationPlan.everyHours : undefined}
                    onFreshDraftSaved={trackNamedDraft} onFreshWriteState={trackNamedWrite} canSaveFresh={canSaveNamedDraft}
                    disabled={loading || hydrating || showingPostSuccess || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery || purchaseRecovery.locator.kind !== 'none'} />}
                {canUsePatterns && selectedPharmacy && <PostingPatterns key={patternScope}
                    pharmacyId={Number(pharmacyId)} pharmacyName={selectedPharmacy.name || 'Selected pharmacy'}
                    canSave={activeStep === 'review'}
                    disabled={loading || hydrating || showingPostSuccess || Boolean(privateDraftWriteRef.current) || (freshWriteBlocked && freshWrite?.state === 'pending') || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery
                        || purchaseRecovery.locator.kind !== 'none'}
                    draft={postingDraft} automatic={escalationPlan.mode === 'auto' ? { everyHours: escalationPlan.everyHours } : null}
                    onApply={applyPostingPattern} />}
                </View> : null}
                {historyCurrent && historyDraft && <View style={{ gap: space.xs }}>
                    <Text accessibilityRole="header">New draft from shift history</Text>
                    <Text>Review new dates, pay, and who can see the shift. The original shift and any saved drafts stay unchanged.</Text>
                    {historyDraft.seed.clockWindows.length > 0 && <Text>Past shift times for reference only: {historyDraft.seed.clockWindows
                        .map(window => `${window.startTime}–${window.endTime}`).join(', ')}</Text>}
                </View>}
                {namedPattern && <View style={{ gap: space.xs }}>
                    <Text accessibilityRole="header">New draft from {namedPattern.seed.name}</Text>
                    <Text>Add new dates and review pay, audience and fees. Your original pattern stays unchanged.</Text>
                    {namedPattern.seed.clockWindows.length > 0 && <Text>Saved time hints only: {namedPattern.seed.clockWindows
                        .map(window => `${window.startTime}–${window.endTime}`).join(', ')}</Text>}
                    {!!namedPattern.notice && <Text accessibilityLiveRegion="polite">{namedPattern.notice}</Text>}
                    <Button disabled={loading || showingPostSuccess || (freshWriteBlocked && freshWrite?.state === 'pending') || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery}
                        onPress={() => {
                            if (patternTransition.current || postingBusyRef.current || namedWriteBlocked(true) || purchaseLive.current.view.hasRecovery) return;
                            Alert.alert('Start a blank draft?', 'This clears the pattern from this form. Saved shifts and drafts will not change.', [
                                { text: 'Keep editing', style: 'cancel' },
                                { text: 'Start blank', onPress: () => void resetNamedPatternToBlank() },
                            ]);
                        }}>Start blank</Button>
                </View>}
                {purchaseRecovery.visible&&<PostingPurchasePanel controller={purchaseRecovery.controller} view={purchaseRecovery.view}
                    formSignature={formSignature} onReview={reviewPurchase} onAnother={startNewPurchasePosting} vacancyCount={vacancyCount}
                    onVacancyCountChange={edited(setVacancyCount)} disabled={loading||hydrating||freshWriteBlocked||(historyCurrent&&activeStep!=='review')} freshDraft={Boolean(freshDraft)}/>}
                <PostShiftProgress steps={stepOrder} active={activeStep}
                    onSelect={(step) => { if (editingId || stepOrder.indexOf(step) < stepOrder.indexOf(activeStep)) setActiveStep(step); }} />

                {activeStep === 'visibility' && wideningPharmacyReview && escalationPlan.mode === 'custom' && (
                    <HelperText type="info" accessibilityLiveRegion="polite">
                        {editableWideningKeys.length > 0 ? changedPharmacyWideningMessage
                            : 'Widening times from the previous pharmacy were cleared.'}
                    </HelperText>
                )}
                {renderStep(activeStep)}

                {error && activeStep !== 'timetable' ? <HelperText type="error" accessibilityLiveRegion="polite" style={{ fontSize: 14, fontWeight: '600' }}>{error}</HelperText> : null}

                {/* In the scroll, not under the footer, so the raised Post shift tab never covers it. */}
                {!editingId && !freshDraft && !showingPostSuccess && <Button onPress={anotherPost} disabled={loading || hydrating || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery || purchaseRecovery.locator.kind !== 'none'}>Start over</Button>}

            </ScrollView>

                {error && activeStep === 'timetable' ? (
                    <HelperText type="error" accessibilityRole="alert" accessibilityLiveRegion="polite"
                        style={{ paddingHorizontal: space.lg, fontSize: 14, fontWeight: '600' }}>
                        {error}
                    </HelperText>
                ) : null}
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
                            disabled={knownProprietorBlock || !canSubmit || loading || showingPostSuccess || purchaseRecovery.view.busy || (!editingId&&purchaseRecovery.view.hasRecovery)
                                || freshWriteBlocked || Boolean(patternReviewProblem) || (requiresAutomaticReview && !patternReviewApproved)}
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

            <Snackbar
                visible={!!toast}
                onDismiss={dismissToast}
                action={showingPostSuccess && !editingId && !historyCurrent ? { label: 'Post another', onPress: anotherPost } : showingPostSuccess ? { label: 'View shifts', onPress: dismissToast } : undefined}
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
                    if (!historyActionIsCurrent()) return;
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
                    if (!historyActionIsCurrent()) return;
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
                visible={escalationPicker.open && manualPickerIsCurrent()}
                onDismiss={() => { if (manualPickerIsCurrent()) {
                    manualPickerScope.current = null;
                    setEscalationPicker({ key: null, open: false });
                } }}
                date={escalationPickerDay(escalationPicker.key ? escalationPickerWall(escalationDates[escalationPicker.key], manualTimeZone) : '')
                    ?? escalationPickerDay(manualToday)}
                onConfirm={({ date }) => {
                    if (!historyActionIsCurrent() || !manualPickerIsCurrent()) return;
                    const key = escalationPicker.key;
                    // Retire this modal's callbacks before transferring to the clock.
                    manualPickerScope.current = date && key ? { scope: manualScope } : null;
                    if (date && key) {
                        setPendingEscalationDate(withEscalationDate(date, escalationPickerWall(escalationDates[key], manualTimeZone)));
                        // Date and time are one decision. Cancel must never schedule a default 09:00 silently.
                        setEscalationTimePicker({ key, open: true });
                    }
                    setEscalationPicker({ key: null, open: false });
                }}
            />
            <TimePickerModal
                locale="en"
                visible={escalationTimePicker.open && manualPickerIsCurrent()}
                onDismiss={() => {
                    if (!manualPickerIsCurrent()) return;
                    manualPickerScope.current = null;
                    setPendingEscalationDate(null);
                    setEscalationTimePicker({ key: null, open: false });
                }}
                hours={getEscalationClock(pendingEscalationDate ?? (escalationTimePicker.key ? escalationPickerWall(escalationDates[escalationTimePicker.key], manualTimeZone) : null)).hours}
                minutes={getEscalationClock(pendingEscalationDate ?? (escalationTimePicker.key ? escalationPickerWall(escalationDates[escalationTimePicker.key], manualTimeZone) : null)).minutes}
                use24HourClock
                onConfirm={({ hours, minutes }) => {
                    if (!historyActionIsCurrent() || !manualPickerIsCurrent()) return;
                    const key = escalationTimePicker.key;
                    if (key) {
                        const saved = escalationDates[key];
                        const savedWall = escalationPickerWall(saved, manualTimeZone);
                        const wall = withEscalationTime(pendingEscalationDate ?? savedWall, hours, minutes);
                        const next = wall && manualTimeZone
                            ? (wall === savedWall && explicitEscalationInstant(saved) ? saved : remainingWorkStartInstant(wall, manualTimeZone))
                            : null;
                        if (!next) {
                            setRejectedManualWidening(previous => ({ scope: manualAuthoringScope,
                                keys: Array.from(new Set([...(previous?.scope === manualAuthoringScope ? previous.keys : []), key])) }));
                            setError(manualTimeMessage);
                        } else {
                            setRejectedManualWidening(previous => previous?.scope === manualAuthoringScope
                                ? { ...previous, keys: previous.keys.filter(name => name !== key) } : previous);
                            setWideningPharmacyReview(false);
                            if (next !== saved) { markTouched(); setEscalation(key, next); }
                            setError('');
                        }
                    }
                    manualPickerScope.current = null;
                    setPendingEscalationDate(null);
                    setEscalationTimePicker({ key: null, open: false });
                }}
            />
        </SafeAreaView>
    );
}
