import PrivatePostingDrafts from './PrivatePostingDrafts';
import { regionalEscalationChoices, pharmacistAdvertisingMessage } from '@chemisttasker/shared-core';
import { capturePrivatePostingDraft, postingPurchaseDraftSignature, postingPurchaseSelection, restorePrivatePostingDraft, type PrivatePostingDraft, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { usePostingPurchase } from './usePostingPurchase';
import PostingPurchasePanel from './PostingPurchasePanel';
import { useShiftDescriptionTemplate } from './useShiftDescriptionTemplate';
import { buildPostingPurchasePayload, buildShiftPostingPayload, buildShiftPostingPreview, validateShiftPostingDraft, haveShiftPostingSlotRatesChanged, getShiftPostingOwnerAdjustedRate, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { useShiftPricing } from './useShiftPricing';
import { useShiftTimetable } from './useShiftTimetable';
import { normalizeWorkloadTags, pharmacySoftwareDefaults, mergeSoftwareDefaults, type SupportEntry } from '@chemisttasker/shared-core';
import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
import { normalizeShiftRequirements, canNotifyShiftChainMembers, isPrivateShiftBooking, automaticShiftEscalationDates, type ShiftEscalationPlan } from '@chemisttasker/shared-core';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Container,
  Alert,
  Paper,
  Snackbar,
  useTheme,
  useMediaQuery,
  Stack,
  Typography,
} from '@mui/material';
import { BadgeCheck, CalendarClock, ClipboardList, Radar, ScanEye, Wallet } from 'lucide-react';
import type { AxiosInstance } from 'axios';
import dayjs from 'dayjs';
import {
  Shift,
  EscalationLevelKey,
  fetchPharmaciesService,
  fetchWorkerShiftDetailService,
  expandShiftDraftSlots,
  createOwnerShiftService,
  updateOwnerShiftService,
} from '@chemisttasker/shared-core';
import PostShiftWizardShell, { type PostShiftWizardStep } from './PostShiftWizardShell';
import PostShiftDetailsStep from './PostShiftDetailsStep';
import PostShiftSkillsStep from './PostShiftSkillsStep';
import PostShiftVisibilityStep from './PostShiftVisibilityStep';
import PostShiftPayStep from './PostShiftPayStep';
import PostShiftTimetableStep from './PostShiftTimetableStep';
import PostShiftFeePreview from './PostShiftFeePreview';
import { saveFormOnSessionExpiry, takeSessionExpiryForm } from '../../landing_next/shared/browser-session';

import {
  type PharmacyOption,
  toRateInputString,
  getSlotRateValue,
  firstPresent,
  formatPostShiftError,
  toInputDateTimeLocal,
  normalizePrefillRole,
  ORG_ROLE_VALUES,
  readPostShiftPrefill,
} from './helpers';

export type PostShiftFormProps = {
  onCompleted?: () => void;
  /** Signed-in user from the host app's auth context. */
  user: { id?: number | string; memberships?: any[] } | null | undefined;
  activePersona?: string | null;
  activeAdminPharmacyId?: number | null;
  postingSurface?: PostingPurchaseSurface | null;
  onStartNewPosting?: () => void;
  navigate: (to: string | number) => void;
  search: string;
  isDarkMode: boolean;
  apiClient: AxiosInstance;
  /** Page heading in the host app's style; omitted when embedded. */
  renderHeader: (title: string, subtitle: string) => React.ReactNode;
  /** Job board card for the draft; adds a Review step before posting. */
  renderPreview?: (draft: Shift) => React.ReactNode;
};

type InterruptedPosting = {
  pharmacyId: number;
  payload: PrivatePostingDraft['payload'];
  step: number;
  escalationPlan: ShiftEscalationPlan;
  timetable: Pick<ReturnType<typeof useShiftTimetable>, 'slotDate' | 'slotStartTime' | 'slotEndTime' | 'isRecurring' |
    'recurringDays' | 'recurringEndDate' | 'selectedDates' | 'selectedDateTimes' | 'calendarView'>;
};

/** The whole Post shift wizard, shared by Vite and Next; the hosts only supply routing, auth, API and header. */
const PostShiftForm: React.FC<PostShiftFormProps> = ({
  onCompleted, user, activePersona, activeAdminPharmacyId, postingSurface = null, onStartNewPosting, navigate, search, isDarkMode, renderHeader, renderPreview,
}) => {


  const scopedPharmacyId =
    activePersona === "admin" && typeof activeAdminPharmacyId === "number"
      ? activeAdminPharmacyId
      : null;

  const params = new URLSearchParams(search);
  const adminRedirectBase = scopedPharmacyId != null ? `/dashboard/admin/${scopedPharmacyId}` : null;
  const editingShiftId = params.get('edit');
  const isEmbedded = params.get('embedded') === '1';
  const {
    pharmacyId: prefillPharmacyId,
    roleNeeded: prefillRoleNeeded,
    date: prefillDate,
    dates: prefillDatesParam,
    startTime: prefillStartTime,
    endTime: prefillEndTime,
    visibility: prefillVisibility,
    employmentType: prefillEmploymentType,
    dedicatedUser: prefillDedicatedUser,
    hasPrefill,
  } = readPostShiftPrefill(search);

  const orgMembership = useMemo(() => {
    const memberships = Array.isArray(user?.memberships) ? user.memberships : [];
    return memberships.find((membership: any) => {
      if (!membership || typeof membership !== 'object') return false;
      const role = membership.role;
      return typeof role === 'string' && ORG_ROLE_VALUES.includes(role);
    });
  }, [user?.memberships]);
  const isOrganizationUser = Boolean(orgMembership);

  // --- Form State ---
  const [pharmacies, setPharmacies] = useState<PharmacyOption[]>([]);
  const [pharmacyId, setPharmacyId] = useState<number | ''>(() =>
    scopedPharmacyId ?? ''
  );
  const [employmentType, setEmploymentType] = useState<string>('LOCUM');
  const [roleNeeded, setRoleNeeded] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [workloadTags, setWorkloadTags] = useState<string[]>([]);
  const [supportOnShift, setSupportOnShift] = useState<SupportEntry[]>([]);
  const [dedicatedUserId, setDedicatedUserId] = useState<number | null>(null);
  const isPrivateBooking = isPrivateShiftBooking(dedicatedUserId ?? prefillDedicatedUser);
  const presetInitializedScopes = useRef(new Set<string>());
  const [mustHave, setMustHave] = useState<string[]>([]);
  const [niceToHave, setNiceToHave] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<string>('');
  const [escalationDates, setEscalationDates] = useState<Record<string, string>>({});
  const [escalationPlan, setEscalationPlan] = useState<ShiftEscalationPlan>({ mode: 'off', everyHours: 24 });
  const [singleUserOnly, setSingleUserOnly] = useState(false);
  const [flexibleTiming, setFlexibleTiming] = useState(false);
  const [postAnonymously, setPostAnonymously] = useState(false);
  const [hasTravel, setHasTravel] = useState(false);
  const [hasAccommodation, setHasAccommodation] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);
  const [notifyPharmacyStaff, setNotifyPharmacyStaff] = useState(false);
  const [notifyFavoriteStaff, setNotifyFavoriteStaff] = useState(false);
  const [notifyChainMembers, setNotifyChainMembers] = useState(false);

  // --- UI State ---
  const [submitting, setSubmitting] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
  const [activeStep, setActiveStep] = useState(0);
  const [prefillAppliedFor, setPrefillAppliedFor] = useState<string | null>(null);
  const [escalationRegion, setEscalationRegion] = useState('');
  const [vacancyCount, setVacancyCount] = useState('1');
  const initialSlotsJsonRef = useRef<string | null>(null);
  const initialRatesJsonRef = useRef<string | null>(null);

  const selectedPharmacy = useMemo(
    () => pharmacies.find((x) => x.id === pharmacyId),
    [pharmacyId, pharmacies]
  );
  const showSnackbar = (msg: string, severity: 'success' | 'error' = 'success') => setSnackbar({ open: true, message: msg, severity });
  const { slots, setSlots, slotDate, setSlotDate, slotStartTime, setSlotStartTime, slotEndTime, setSlotEndTime, isRecurring, setIsRecurring, recurringDays, setRecurringDays, recurringEndDate, setRecurringEndDate, selectedDates, setSelectedDates, selectedDateTimes, setSelectedDateTimes, calendarView, setCalendarView, timetableError, setTimetableError, todayStart, setCalendarDate, minCalendarDate, maxCalendarDate, safeCalendarDate, calendarTimeBounds, expandedSlots, calendarEvents, selectedDateSet, getDefaultTimesForDate, slotDateHours, closedSelectedDates, mergeSelectedDates, eventStyleGetter, dayPropGetter, handleAddManualSlot, handleAddSelectedDate, handleAddAllSelectedDates, handleEditSlot } = useShiftTimetable({ selectedPharmacy, editingShiftId, showSnackbar });

  const { rateType, setRateType, paymentPreference, setPaymentPreference, rateWeekday, setRateWeekday, rateSaturday, setRateSaturday, rateSunday, setRateSunday, ratePublicHoliday, setRatePublicHoliday, rateEarlyMorning, setRateEarlyMorning, rateLateNight, setRateLateNight, savingPharmacyRates, slotRateRows, setSlotRateRows, ownerBonus, setOwnerBonus, ftptPayMode, setFtptPayMode, minHourly, setMinHourly, maxHourly, setMaxHourly, minAnnual, setMinAnnual, maxAnnual, setMaxAnnual, superPercent, setSuperPercent, locumSuperIncluded, setLocumSuperIncluded, handleSlotRateChange, handleSavePharmacyRateDefaults, restoreSavedPricing } = useShiftPricing({ employmentType, pharmacyId, roleNeeded, expandedSlots, selectedPharmacy, editingShiftId, setPharmacies, showSnackbar });

  const { descriptionTemplate, descriptionTemplateLoading, descriptionTemplateSaving, handleUseDescriptionTemplate, handleSaveDescriptionTemplate, setDescriptionTemplateAutoAppliedKey } = useShiftDescriptionTemplate({ pharmacyId, roleNeeded, editingShiftId, description, setDescription, showSnackbar });

  // --- Data Loading ---
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      let loadedPharmacies: PharmacyOption[] = [];
      try {
        const list = await fetchPharmaciesService({});
        loadedPharmacies = (
          scopedPharmacyId != null
            ? list.filter((item: PharmacyOption) => Number(item.id) === scopedPharmacyId)
            : list
        ) as PharmacyOption[];
        if (!cancelled) {
          setPharmacies(loadedPharmacies);
          if (!editingShiftId && !prefillPharmacyId && scopedPharmacyId == null && loadedPharmacies.length > 0) {
            setPharmacyId((current) => current || Number(loadedPharmacies[0].id));
          }
        }
      } catch {
        if (!cancelled) {
          showSnackbar('Failed to load pharmacies', 'error');
        }
      }

      if (editingShiftId) {
        try {
          const detail = await fetchWorkerShiftDetailService(Number(editingShiftId));
          const detailPharmacyId =
            detail.pharmacy ?? detail.pharmacyId ?? detail.pharmacyDetail?.id ?? null;
          if (scopedPharmacyId != null && detailPharmacyId !== scopedPharmacyId) {
            showSnackbar('You do not have access to this shift.', 'error');
            navigate(-1);
            return;
          }
          if (cancelled) {
            return;
          }
          setPharmacyId(scopedPharmacyId ?? detailPharmacyId ?? '');
          const pharmacyDefaults = loadedPharmacies.find((item: PharmacyOption) => Number(item.id) === Number(detailPharmacyId));
          setEmploymentType(detail.employmentType ?? '');
          setDedicatedUserId(typeof detail.dedicatedUser === 'number' ? detail.dedicatedUser : null);
          setRoleNeeded(detail.roleNeeded ?? '');
          setDescription(detail.description ?? '');
          setWorkloadTags(normalizeWorkloadTags(skillsRegistry as any, detail.workloadTags ?? []));
          setSupportOnShift(detail.supportOnShift ?? []);
          setMustHave(normalizeShiftRequirements(skillsRegistry as any, detail.mustHave ?? []));
          setNiceToHave(normalizeShiftRequirements(skillsRegistry as any, detail.niceToHave ?? []));
          setVisibility(detail.visibility ?? 'FULL_PART_TIME');
          const incomingRateType = detail.rateType ?? '';
          setRateType(incomingRateType || 'FLEXIBLE');
          const initWeekday = toRateInputString(firstPresent((detail as any).rateWeekday, (detail as any).rate_weekday, (pharmacyDefaults as any)?.rateWeekday, (pharmacyDefaults as any)?.rate_weekday));
          setRateWeekday(initWeekday);
          const initSaturday = toRateInputString(firstPresent((detail as any).rateSaturday, (detail as any).rate_saturday, (pharmacyDefaults as any)?.rateSaturday, (pharmacyDefaults as any)?.rate_saturday));
          setRateSaturday(initSaturday);
          const initSunday = toRateInputString(firstPresent((detail as any).rateSunday, (detail as any).rate_sunday, (pharmacyDefaults as any)?.rateSunday, (pharmacyDefaults as any)?.rate_sunday));
          setRateSunday(initSunday);
          const initPublicHoliday = toRateInputString(firstPresent((detail as any).ratePublicHoliday, (detail as any).rate_public_holiday, (pharmacyDefaults as any)?.ratePublicHoliday, (pharmacyDefaults as any)?.rate_public_holiday));
          setRatePublicHoliday(initPublicHoliday);
          const initEarlyMorning = toRateInputString(firstPresent((detail as any).rateEarlyMorning, (detail as any).rate_early_morning, (pharmacyDefaults as any)?.rateEarlyMorning, (pharmacyDefaults as any)?.rate_early_morning));
          setRateEarlyMorning(initEarlyMorning);
          const initLateNight = toRateInputString(firstPresent((detail as any).rateLateNight, (detail as any).rate_late_night, (pharmacyDefaults as any)?.rateLateNight, (pharmacyDefaults as any)?.rate_late_night));
          setRateLateNight(initLateNight);
          const initOwnerBonus = toRateInputString(getShiftPostingOwnerAdjustedRate(detail));
          setOwnerBonus(initOwnerBonus);
          setMinHourly(toRateInputString((detail as any).minHourlyRate ?? (detail as any).min_hourly_rate));
          setMaxHourly(toRateInputString((detail as any).maxHourlyRate ?? (detail as any).max_hourly_rate));
          setMinAnnual(toRateInputString((detail as any).minAnnualSalary ?? (detail as any).min_annual_salary));
          setMaxAnnual(toRateInputString((detail as any).maxAnnualSalary ?? (detail as any).max_annual_salary));
          setPaymentPreference(detail.paymentPreference ?? (detail as any).payment_preference ?? '');
          setFlexibleTiming(Boolean((detail as any).flexibleTiming ?? (detail as any).flexible_timing));
          setSingleUserOnly(Boolean(detail.singleUserOnly));
          setPostAnonymously(Boolean(detail.postAnonymously));
          setHasTravel(Boolean((detail as any).hasTravel ?? (detail as any).has_travel));
          setHasAccommodation(Boolean((detail as any).hasAccommodation ?? (detail as any).has_accommodation));
          setIsUrgent(Boolean((detail as any).isUrgent ?? (detail as any).is_urgent));
          const detailSuper = (detail as any).superPercent ?? (detail as any).super_percent;
          if (detailSuper === null || detailSuper === undefined) {
            setLocumSuperIncluded(true);
          } else {
            setLocumSuperIncluded(Number(detailSuper) > 0);
          }
          setEscalationRegion(detail.escalationRegion || '');
          setEscalationDates({
            LOCUM_CASUAL: toInputDateTimeLocal(detail.escalateToLocumCasual),
            OWNER_CHAIN: toInputDateTimeLocal(detail.escalateToOwnerChain),
            REGION: toInputDateTimeLocal(detail.escalateToRegion),
            ORG_CHAIN: toInputDateTimeLocal(detail.escalateToOrgChain),
            PLATFORM: toInputDateTimeLocal(detail.escalateToPlatform),
          });
          setEscalationPlan({ mode: [detail.escalateToLocumCasual, detail.escalateToOwnerChain, detail.escalateToRegion, detail.escalateToOrgChain, detail.escalateToPlatform].some(Boolean) ? 'custom' : 'off', everyHours: 24 });
          const parsedSlots = (detail.slots ?? []).map((slot: NonNullable<Shift['slots']>[number]) => ({
            date: slot.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            isRecurring: Boolean(slot.isRecurring),
            recurringDays: slot.recurringDays ?? [],
            recurringEndDate: slot.recurringEndDate ?? '',
          }));

          setSlots(parsedSlots);
          const expanded = expandShiftDraftSlots(parsedSlots);
          const rawSlots = detail.slots ?? [];
          const initialSlotRateRows = expanded.map((slot) => {
            const raw = rawSlots[slot.sourceIndex];
            const rate = toRateInputString(getSlotRateValue(raw));
            return { rate, status: rate ? 'success' as const : 'idle' as const, dirty: Boolean(rate) };
          });
          setSlotRateRows(initialSlotRateRows);
          initialSlotsJsonRef.current = JSON.stringify(parsedSlots);
          initialRatesJsonRef.current = JSON.stringify({
            rateType: incomingRateType || 'FLEXIBLE',
            rateWeekday: initWeekday,
            rateSaturday: initSaturday,
            rateSunday: initSunday,
            ratePublicHoliday: initPublicHoliday,
            rateEarlyMorning: initEarlyMorning,
            rateLateNight: initLateNight,
            ownerBonus: initOwnerBonus,
            slotRates: initialSlotRateRows.map((r) => r.rate),
          });



        } catch {
          if (!cancelled) {
            showSnackbar('Failed to load shift for editing', 'error');
          }
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [editingShiftId, scopedPharmacyId, navigate]);

  useEffect(() => {
    const prefillSignature = [
      prefillPharmacyId,
      prefillRoleNeeded,
      prefillDate,
      prefillDatesParam,
      prefillStartTime,
      prefillEndTime,
      prefillVisibility,
      prefillEmploymentType,
      prefillDedicatedUser,
      scopedPharmacyId,
    ].join('|');

    if (!hasPrefill || editingShiftId || prefillAppliedFor === prefillSignature) {
      return;
    }

    const parsedPrefillDates = (prefillDatesParam || '')
      .split(',')
      .map((d) => d.trim())
      .filter((d) => d.length > 0 && dayjs(d, 'YYYY-MM-DD', true).isValid());

    const parsedPharmacyId = prefillPharmacyId ? Number(prefillPharmacyId) : null;
    if (parsedPharmacyId && scopedPharmacyId == null) {
      setPharmacyId(parsedPharmacyId);
    }
    const normalizedPrefillRole = normalizePrefillRole(prefillRoleNeeded);
    if (normalizedPrefillRole) {
      setRoleNeeded(normalizedPrefillRole);
    }
    if (prefillEmploymentType) {
      setEmploymentType(prefillEmploymentType);
    }
    if (prefillVisibility) {
      setVisibility(prefillVisibility);
    }

    const startTime = prefillStartTime || slotStartTime;
    const endTime = prefillEndTime || slotEndTime;
    if (prefillStartTime) {
      setSlotStartTime(prefillStartTime);
    }
    if (prefillEndTime) {
      setSlotEndTime(prefillEndTime);
    }

    if (parsedPrefillDates.length > 0) {
      setSelectedDates(parsedPrefillDates);
      setSlotDate(parsedPrefillDates[0]);
      setSlots(
        parsedPrefillDates.map((date) => ({
          date,
          startTime,
          endTime,
          isRecurring: false,
          recurringDays: [],
          recurringEndDate: '',
        }))
      );
      const parsedDate = dayjs(parsedPrefillDates[0]);
      if (parsedDate.isValid()) {
        setCalendarDate(parsedDate.toDate());
      }
      setSelectedDateTimes((prev) => {
        const next = { ...prev };
        parsedPrefillDates.forEach((date) => {
          next[date] = { startTime, endTime };
        });
        return next;
      });
    } else if (prefillDate) {
      setSlotDate(prefillDate);
      setSelectedDates([prefillDate]);
      setSlots([
        {
          date: prefillDate,
          startTime,
          endTime,
          isRecurring: false,
          recurringDays: [],
          recurringEndDate: '',
        },
      ]);
      const parsedDate = dayjs(prefillDate);
      if (parsedDate.isValid()) {
        setCalendarDate(parsedDate.toDate());
      }
      setSelectedDateTimes((prev) => ({
        ...prev,
        [prefillDate]: { startTime, endTime },
      }));
    }

    if (prefillDedicatedUser) {
      const parsedDedicated = Number(prefillDedicatedUser);
      if (!Number.isNaN(parsedDedicated)) {
        setDedicatedUserId(parsedDedicated);
      }
    }

    setPrefillAppliedFor(prefillSignature);
  }, [hasPrefill, editingShiftId, prefillAppliedFor, prefillPharmacyId, prefillRoleNeeded, prefillDate, prefillDatesParam, prefillStartTime, prefillEndTime, prefillVisibility, prefillEmploymentType, prefillDedicatedUser, scopedPharmacyId, slotStartTime, slotEndTime]);

  useEffect(() => {
    if (scopedPharmacyId != null) {
      setPharmacyId(scopedPharmacyId);
    }
  }, [scopedPharmacyId]);
  const allowedVis = useMemo<EscalationLevelKey[]>(() => {
    const p = pharmacies.find(x => x.id === pharmacyId);
    if (!p) return [];

    const tiers: EscalationLevelKey[] = ['FULL_PART_TIME', 'LOCUM_CASUAL'];
    if (p.hasChain) {
      tiers.push('OWNER_CHAIN');
    }
    if (regionalEscalationChoices(p).length) tiers.push('REGION');
    if (p.claimed) {
      tiers.push('ORG_CHAIN');
    }
    tiers.push('PLATFORM');
    return tiers;
  }, [pharmacyId, pharmacies]);

  useEffect(() => {
    if (allowedVis.length === 0) return;
    if (isPrivateBooking && allowedVis.includes('LOCUM_CASUAL')) {
      if (visibility !== 'LOCUM_CASUAL') {
        setVisibility('LOCUM_CASUAL');
      }
      return;
    }
    if (!allowedVis.includes(visibility)) {
      setVisibility(allowedVis[0]);
    }
  }, [allowedVis, visibility, isPrivateBooking]);

  const regionalChoices = regionalEscalationChoices(selectedPharmacy);
  const regionalChoiceKey = regionalChoices.join('|');
  useEffect(() => { setEscalationRegion(current => regionalChoices.includes(current) ? current : ''); }, [pharmacyId, regionalChoiceKey]);
  const escalationTierKey = allowedVis.join(',');
  useEffect(() => {
    if (escalationPlan.mode === 'auto' && !isPrivateBooking) {
      setEscalationDates(automaticShiftEscalationDates(allowedVis, visibility, escalationPlan.everyHours));
    }
  }, [escalationTierKey, visibility, escalationPlan.mode, escalationPlan.everyHours, isPrivateBooking]); // eslint-disable-line react-hooks/exhaustive-deps

  const showNotifyPharmacyStaff = !isPrivateBooking && !editingShiftId && ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'].includes(visibility);
  const showNotifyFavoriteStaff = !isPrivateBooking && !editingShiftId && ['LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'].includes(visibility);
  const showNotifyChainMembers = !isPrivateBooking && !editingShiftId && canNotifyShiftChainMembers(allowedVis, visibility);
  const canPostAnonymously = !isPrivateBooking && ['ORG_CHAIN', 'PLATFORM'].includes(visibility);

  useEffect(() => {
    if (!showNotifyPharmacyStaff) setNotifyPharmacyStaff(false);
    if (!showNotifyFavoriteStaff) setNotifyFavoriteStaff(false);
    if (!showNotifyChainMembers) setNotifyChainMembers(false);
  }, [showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers]);

  useEffect(() => {
    if (!canPostAnonymously) setPostAnonymously(false);
  }, [canPostAnonymously]);

  // New shifts start with the pharmacy's own software (one per category) as preferred experience, by registry ID.
  // Switching pharmacy or role swaps those defaults; other preferred skills stay selected.
  const softwareDefaults = useRef<string[]>([]);
  const restoredSoftwareScope = useRef('');
  useEffect(() => {
    if (editingShiftId || !selectedPharmacy || !roleNeeded || restoredSoftwareScope.current === `${pharmacyId}:${roleNeeded}`) return;
    const next = pharmacySoftwareDefaults(skillsRegistry as any, roleNeeded as any, (selectedPharmacy as any).software || []);
    const previous = softwareDefaults.current;
    softwareDefaults.current = next;
    setNiceToHave(current => mergeSoftwareDefaults(current, mustHave, previous, next));
  }, [selectedPharmacy, roleNeeded, editingShiftId]); // eslint-disable-line react-hooks/exhaustive-deps

  const isLocumLike = useMemo(
    () => employmentType === 'LOCUM' || employmentType === 'CASUAL',
    [employmentType]
  );

  const steps = useMemo<PostShiftWizardStep[]>(() => [
    { key: 'details', label: 'Details', icon: ClipboardList, tone: 'violet' },
    { key: 'skills', label: 'Skills', icon: BadgeCheck, tone: 'blue' },
    { key: 'visibility', label: 'Who sees it', icon: Radar, tone: 'cyan' },
    ...(isLocumLike ? [{ key: 'timetable', label: 'Dates', icon: CalendarClock, tone: 'magenta' as const }] : []),
    { key: 'pay', label: 'Pay', icon: Wallet, tone: 'blue' },
    ...(renderPreview ? [{ key: 'review', label: 'Review', icon: ScanEye, tone: 'violet' as const }] : []),
  ], [isLocumLike, renderPreview]);

  const areSlotsModified = () => {
    if (!editingShiftId || initialSlotsJsonRef.current === null) return true;
    return JSON.stringify(slots) !== initialSlotsJsonRef.current;
  };
  const areRatesModified = () => {
    if (!editingShiftId || initialRatesJsonRef.current === null) return true;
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

  const postingDraft = (): ShiftPostingDraft => ({ pharmacyId, roleNeeded, employmentType, description, vacancyCount, workloadTags, supportOnShift, mustHave, niceToHave, dedicatedUserId, singleUserOnly, rateType, ownerBonus, paymentPreference, locumSuperIncluded, rateWeekday, rateSaturday, rateSunday, ratePublicHoliday, rateEarlyMorning, rateLateNight, ftptPayMode, minHourly, maxHourly, minAnnual, maxAnnual, superPercent, slots, expandedSlots, slotRateRows, canPostAnonymously, showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, hasTravel, hasAccommodation, isUrgent, flexibleTiming, visibility, escalationRegion, escalationDates, editingShiftId, postAnonymously, slotsModified: areSlotsModified(), ratesModified: areRatesModified() });
  const purchaseDraftRef = useRef<PrivatePostingDraft | null>(null);
  const purchaseDraftScope = `${user?.id}:${postingSurface}:${pharmacyId}`;
  const purchaseDraftScopeRef = useRef(purchaseDraftScope);
  if (purchaseDraftScopeRef.current !== purchaseDraftScope) { purchaseDraftRef.current = null; purchaseDraftScopeRef.current = purchaseDraftScope; }
  const formSignature = postingPurchaseDraftSignature(buildPostingPurchasePayload(postingDraft()));
  const isNewFtpt = !editingShiftId && ['FULL_TIME', 'PART_TIME'].includes(employmentType);
  const purchaseRecovery = usePostingPurchase({ userId:user?.id, pharmacyId, surface:postingSurface, enabled:!editingShiftId,
    applicable:isNewFtpt, search, formSignature, onDraftSaved:row=>{purchaseDraftRef.current=row;} });
  const restorePostingInputs = (payload: PrivatePostingDraft['payload'], site: number) => {
    restoredSoftwareScope.current = `${site}:${payload.roleNeeded}`;
    setDescriptionTemplateAutoAppliedKey(`${site}:${payload.roleNeeded}`);
    restorePrivatePostingDraft(payload, {
      roleNeeded: setRoleNeeded, employmentType: setEmploymentType, description: setDescription, vacancyCount: setVacancyCount,
      workloadTags: setWorkloadTags, supportOnShift: setSupportOnShift, mustHave: setMustHave, niceToHave: setNiceToHave,
      dedicatedUserId: setDedicatedUserId, singleUserOnly: setSingleUserOnly, rateType: setRateType, ownerBonus: setOwnerBonus,
      paymentPreference: setPaymentPreference, locumSuperIncluded: setLocumSuperIncluded,
      rateWeekday: setRateWeekday, rateSaturday: setRateSaturday, rateSunday: setRateSunday,
      ratePublicHoliday: setRatePublicHoliday, rateEarlyMorning: setRateEarlyMorning, rateLateNight: setRateLateNight,
      ftptPayMode: setFtptPayMode, minHourly: setMinHourly, maxHourly: setMaxHourly,
      minAnnual: setMinAnnual, maxAnnual: setMaxAnnual, superPercent: setSuperPercent, slots: setSlots,
      notifyPharmacyStaff: setNotifyPharmacyStaff, notifyFavoriteStaff: setNotifyFavoriteStaff, notifyChainMembers: setNotifyChainMembers,
      hasTravel: setHasTravel, hasAccommodation: setHasAccommodation, isUrgent: setIsUrgent,
      flexibleTiming: setFlexibleTiming, visibility: setVisibility, escalationRegion: setEscalationRegion, escalationDates: setEscalationDates, postAnonymously: setPostAnonymously,
    });
    restoreSavedPricing(payload.slots || [], payload.slotRateRows || []);
  };
  const restoreSavedDraft = (row: PrivatePostingDraft) => {
    if (row.pharmacy_id !== pharmacyId || editingShiftId) return;
    purchaseDraftRef.current = row;
    restorePostingInputs(row.payload, row.pharmacy_id);
    setEscalationPlan({ mode: Object.values(row.payload.escalationDates || {}).some(Boolean) ? 'custom' : 'off', everyHours: 24 });
    setActiveStep(0);
  };

  const pendingExpiryRestore = useRef<{ destination: string; draft: InterruptedPosting } | null>(null);
  useEffect(() => {
    if (user?.id == null || !postingSurface || onCompleted || isEmbedded || !pharmacies.length) return;
    if (editingShiftId && initialSlotsJsonRef.current === null) return;
    const owner = String(user.id);
    if (purchaseRecovery.view.hasRecovery || purchaseRecovery.locator.kind !== 'none') return;

    const { pathname, search: query, hash } = window.location;
    const destination = pathname + query + hash;
    const pending = pendingExpiryRestore.current;
    const interrupted = pending?.destination === destination ? pending.draft : takeSessionExpiryForm<InterruptedPosting>(owner);
    pendingExpiryRestore.current = null;
    if (interrupted && pharmacies.some(site => site.id === interrupted.pharmacyId)
        && (!editingShiftId || interrupted.pharmacyId === pharmacyId)) {
      const { payload, pharmacyId: site, step, timetable } = interrupted;
      if (site !== pharmacyId) {
        // Let the selected pharmacy load its defaults before restoring the poster's draft rates.
        pendingExpiryRestore.current = { destination, draft: interrupted };
        setPharmacyId(site);
        return;
      }
      restorePostingInputs(payload, site);
      setEscalationPlan(interrupted.escalationPlan);
      setActiveStep(step);
      setSlotDate(timetable.slotDate);
      setSlotStartTime(timetable.slotStartTime);
      setSlotEndTime(timetable.slotEndTime);
      setIsRecurring(timetable.isRecurring);
      setRecurringDays(timetable.recurringDays);
      setRecurringEndDate(timetable.recurringEndDate);
      setSelectedDates(timetable.selectedDates);
      setSelectedDateTimes(timetable.selectedDateTimes);
      setCalendarView(timetable.calendarView);
      const calendarFocus = timetable.selectedDates[0] || timetable.slotDate;
      if (calendarFocus) setCalendarDate(dayjs(calendarFocus).toDate());
      return;
    }

    return saveFormOnSessionExpiry(owner, (): InterruptedPosting | undefined => {
      if (!pharmacyId || !pharmacies.some(site => site.id === pharmacyId) || submitting || purchaseRecovery.view.busy) return;
      return { pharmacyId, payload: capturePrivatePostingDraft(postingDraft()), step: activeStep, escalationPlan,
        timetable: { slotDate, slotStartTime, slotEndTime, isRecurring, recurringDays, recurringEndDate, selectedDates, selectedDateTimes, calendarView } };
    });
  });
  const buildPayload = () => buildShiftPostingPayload(postingDraft());

  // shortcut: the preview leaves out server-computed fields (distance, ratings); fine for a pre-post check.
  const previewShift = (): Shift => buildShiftPostingPreview(postingDraft(), selectedPharmacy) as Shift;

  const reviewPurchase = async () => {
    const validation=validateShiftPostingDraft(postingDraft());
    if(validation){showSnackbar(validation,'error');return;}
    if(!purchaseRecovery.controller){showSnackbar('Choose an authorized pharmacy workspace before reviewing this posting purchase.','error');return;}
    await purchaseRecovery.controller.review(postingDraft(),buildPostingPurchasePayload(postingDraft()),formSignature,purchaseDraftRef.current);
  };
  const startNewPurchasePosting = async () => {
    const selected=purchaseRecovery.view.purchase;
    if(!selected||!purchaseRecovery.controller||!onStartNewPosting)return;
    if(await purchaseRecovery.controller.startAnother(postingPurchaseSelection(selected))) {
      purchaseDraftRef.current=null;onStartNewPosting();
    }
  };

  const handleSubmit = async () => {
    if(submitting||purchaseRecovery.view.busy)return;
    if(!editingShiftId&&(purchaseRecovery.view.hasRecovery||purchaseRecovery.locator.kind!=='none')) {
      await purchaseRecovery.controller?.refresh();return;
    }
    const validation = validateShiftPostingDraft(postingDraft());
    if (validation) return showSnackbar(validation, 'error');

    setSubmitting(true);
    const payload = buildPayload();

    try {
      if(isNewFtpt) {
        const controller=purchaseRecovery.controller;
        if(!controller){showSnackbar('Choose an authorized pharmacy workspace before continuing.','error');return;}
        const legacy=await controller.allowLegacy(buildPostingPurchasePayload(postingDraft()));
        if(!legacy) {
          if(controller.getState().capability==='enabled'&&!controller.getState().error)await reviewPurchase();
          document.querySelector('[data-testid="posting-purchase-panel"]')?.scrollIntoView({block:'start'});
          return;
        }
        if(!controller.canAct())return;
      }
      if (editingShiftId) {
        await updateOwnerShiftService(Number(editingShiftId), payload);
        showSnackbar('Shift updated successfully!');
      } else {
        await createOwnerShiftService(payload);
        if(isNewFtpt&&!purchaseRecovery.controller?.canAct())return;
        showSnackbar('Shift posted successfully!');
      }
      if (onCompleted) {
        onCompleted();
        return;
      }

      const targetPath = adminRedirectBase
        ? `${adminRedirectBase}/shift-center`
        : isOrganizationUser
          ? '/dashboard/organization/shift-center/active'
          : '/dashboard/owner/shift-center';

      setTimeout(() => navigate(targetPath), 1500);
    } catch (err: any) {
      console.error('Post shift failed', err);
      showSnackbar(formatPostShiftError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };
  useEffect(() => {
    if (activeStep > steps.length - 1) {
      setActiveStep(steps.length - 1);
    }
  }, [steps.length, activeStep]);

  const renderStepContent = (step: number) => {
    const stepKey = steps[step]?.key;
    switch (stepKey) {
      case 'details':
        return (
          <PostShiftDetailsStep
            isDarkMode={isDarkMode}
            isEmbedded={isEmbedded}
            pharmacies={pharmacies}
            pharmacyId={pharmacyId}
            setPharmacyId={setPharmacyId}
            scopedPharmacyId={scopedPharmacyId}
            roleNeeded={roleNeeded}
            setRoleNeeded={setRoleNeeded}
            employmentType={employmentType}
            setEmploymentType={setEmploymentType}
            descriptionTemplateLoading={descriptionTemplateLoading}
            descriptionTemplate={descriptionTemplate}
            descriptionTemplateSaving={descriptionTemplateSaving}
            handleUseDescriptionTemplate={handleUseDescriptionTemplate}
            handleSaveDescriptionTemplate={handleSaveDescriptionTemplate}
            description={description}
            setDescription={setDescription}
            hasTravel={hasTravel}
            setHasTravel={setHasTravel}
            hasAccommodation={hasAccommodation}
            setHasAccommodation={setHasAccommodation}
            isUrgent={isUrgent}
            setIsUrgent={setIsUrgent}
            workloadTags={workloadTags}
            setWorkloadTags={setWorkloadTags}
            supportOnShift={supportOnShift}
            setSupportOnShift={setSupportOnShift}
          />
        );
      case 'skills':
        return (
          <PostShiftSkillsStep
            initializedScopes={presetInitializedScopes.current}
            userId={user?.id}
            editing={Boolean(editingShiftId)}
            defaultPreferred={pharmacySoftwareDefaults(skillsRegistry as any, roleNeeded as any, selectedPharmacy?.software || [])}
            roleNeeded={roleNeeded}
            mustHave={mustHave}
            setMustHave={setMustHave}
            niceToHave={niceToHave}
            setNiceToHave={setNiceToHave}
            isDarkMode={isDarkMode}
          />
        );
      case 'visibility':
        return (
          <PostShiftVisibilityStep
            isEmbedded={isPrivateBooking}
            escalationPlan={escalationPlan}
            setEscalationPlan={setEscalationPlan}
            isDarkMode={isDarkMode}
            visibility={visibility}
            setVisibility={setVisibility}
            allowedVis={allowedVis}
            regionalChoices={regionalChoices} escalationRegion={escalationRegion} setEscalationRegion={setEscalationRegion}
            proprietorMessage={pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, visibility)}
            canPostAnonymously={canPostAnonymously}
            postAnonymously={postAnonymously}
            setPostAnonymously={setPostAnonymously}
            showNotifyPharmacyStaff={showNotifyPharmacyStaff}
            showNotifyFavoriteStaff={showNotifyFavoriteStaff}
            showNotifyChainMembers={showNotifyChainMembers}
            notifyPharmacyStaff={notifyPharmacyStaff}
            setNotifyPharmacyStaff={setNotifyPharmacyStaff}
            notifyFavoriteStaff={notifyFavoriteStaff}
            setNotifyFavoriteStaff={setNotifyFavoriteStaff}
            notifyChainMembers={notifyChainMembers}
            setNotifyChainMembers={setNotifyChainMembers}
            escalationDates={escalationDates}
            setEscalationDates={setEscalationDates}
          />
        );
      case 'timetable':
        return (
          <PostShiftTimetableStep
            isDarkMode={isDarkMode}
            isEmbedded={isEmbedded}
            flexibleTiming={flexibleTiming}
            setFlexibleTiming={setFlexibleTiming}
            slotDate={slotDate}
            setSlotDate={setSlotDate}
            slotStartTime={slotStartTime}
            setSlotStartTime={setSlotStartTime}
            slotEndTime={slotEndTime}
            setSlotEndTime={setSlotEndTime}
            slotDateHours={slotDateHours}
            selectedDates={selectedDates}
            setSelectedDates={setSelectedDates}
            selectedDateTimes={selectedDateTimes}
            setSelectedDateTimes={setSelectedDateTimes}
            selectedDateSet={selectedDateSet}
            closedSelectedDates={closedSelectedDates}
            getDefaultTimesForDate={getDefaultTimesForDate}
            mergeSelectedDates={mergeSelectedDates}
            isRecurring={isRecurring}
            setIsRecurring={setIsRecurring}
            recurringDays={recurringDays}
            setRecurringDays={setRecurringDays}
            recurringEndDate={recurringEndDate}
            setRecurringEndDate={setRecurringEndDate}
            singleUserOnly={singleUserOnly}
            setSingleUserOnly={setSingleUserOnly}
            slots={slots}
            setSlots={setSlots}
            handleAddManualSlot={handleAddManualSlot}
            handleAddSelectedDate={handleAddSelectedDate}
            handleAddAllSelectedDates={handleAddAllSelectedDates}
            handleEditSlot={handleEditSlot}
            calendarEvents={calendarEvents}
            safeCalendarDate={safeCalendarDate}
            calendarView={calendarView}
            setCalendarView={setCalendarView}
            setCalendarDate={setCalendarDate}
            dayPropGetter={dayPropGetter}
            eventStyleGetter={eventStyleGetter}
            calendarTimeBounds={calendarTimeBounds}
            minCalendarDate={minCalendarDate}
            maxCalendarDate={maxCalendarDate}
            todayStart={todayStart}
            error={timetableError}
            showError={setTimetableError}
          />
        );
      case 'pay':
        return (
          <PostShiftPayStep
            employmentType={employmentType}
            isDarkMode={isDarkMode}
            isEmbedded={isEmbedded}
            isLocumLike={isLocumLike}
            roleNeeded={roleNeeded}
            rateType={rateType}
            setRateType={setRateType}
            paymentPreference={paymentPreference}
            setPaymentPreference={setPaymentPreference}
            locumSuperIncluded={locumSuperIncluded}
            setLocumSuperIncluded={setLocumSuperIncluded}
            ftptPayMode={ftptPayMode}
            setFtptPayMode={setFtptPayMode}
            minHourly={minHourly}
            setMinHourly={setMinHourly}
            maxHourly={maxHourly}
            setMaxHourly={setMaxHourly}
            minAnnual={minAnnual}
            setMinAnnual={setMinAnnual}
            maxAnnual={maxAnnual}
            setMaxAnnual={setMaxAnnual}
            superPercent={superPercent}
            setSuperPercent={setSuperPercent}
            visibility={visibility}
            escalationDates={escalationDates}
            rateWeekday={rateWeekday}
            setRateWeekday={setRateWeekday}
            rateSaturday={rateSaturday}
            setRateSaturday={setRateSaturday}
            rateSunday={rateSunday}
            setRateSunday={setRateSunday}
            ratePublicHoliday={ratePublicHoliday}
            setRatePublicHoliday={setRatePublicHoliday}
            rateEarlyMorning={rateEarlyMorning}
            setRateEarlyMorning={setRateEarlyMorning}
            rateLateNight={rateLateNight}
            setRateLateNight={setRateLateNight}
            handleSavePharmacyRateDefaults={handleSavePharmacyRateDefaults}
            savingPharmacyRates={savingPharmacyRates}
            pharmacyId={pharmacyId}
            expandedSlots={expandedSlots}
            slotRateRows={slotRateRows}
            ownerBonus={ownerBonus}
            setOwnerBonus={setOwnerBonus}
            handleSlotRateChange={handleSlotRateChange}
          />
        );
      case 'review':
        return renderPreview ? (
          <Stack spacing={2}>
            <Typography color="text.secondary">This is how your shift appears on the job board. Go back to change anything.</Typography>
            {renderPreview(previewShift())}
          </Stack>
        ) : null;
      default: return null;
    }
  };

  // Post Shift follows the shared dashboard theme (it used to build its own off-brand theme here).
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  if (!user) return null;

  return (
      <Container
        maxWidth={false}
        sx={{
          px: isEmbedded ? { xs: 1, sm: 2, md: 3 } : 0,
          py: isEmbedded ? { xs: 1, sm: 1.5 } : 0,
          bgcolor: 'transparent',
          minHeight: 'auto',
          maxWidth: isEmbedded ? '100%' : { xs: '100%', lg: 1200, xl: 1400 },
        }}
      >
        {!isEmbedded && (
          renderHeader(editingShiftId ? 'Edit Shift' : 'Create a New Shift', 'Follow the steps to post a new shift opportunity.')
        )}
        <Paper
          variant={isEmbedded ? undefined : 'outlined'}
          sx={{
            // One flat card for the wizard (stepper + current step), like every other dashboard card.
            p: isEmbedded ? 0 : { xs: 2, md: 3.5 },
            border: isEmbedded ? 'none' : undefined,
            borderRadius: isEmbedded ? 0 : 'var(--ct-card-radius)',
            boxShadow: 'none',
            bgcolor: isEmbedded ? 'transparent' : 'var(--ct-surface-bg)',
            width: '100%',
          }}
        >

          {!editingShiftId && pharmacyId && <PrivatePostingDrafts key={`${user.id}:${activePersona}:${pharmacyId}`}
            pharmacyId={Number(pharmacyId)} draft={postingDraft} onRestore={restoreSavedDraft} disabled={submitting||purchaseRecovery.view.busy||purchaseRecovery.view.hasRecovery} />}
          {purchaseRecovery.visible&&<PostingPurchasePanel controller={purchaseRecovery.controller} view={purchaseRecovery.view}
            formSignature={formSignature} onReview={reviewPurchase} onAnother={startNewPurchasePosting} vacancyCount={vacancyCount} onVacancyCountChange={setVacancyCount} disabled={submitting}/>}
          <PostShiftWizardShell
            steps={steps}
            activeStep={activeStep}
            setActiveStep={setActiveStep}
            isMobile={isMobile}
            isEmbedded={isEmbedded}
            isEditing={Boolean(editingShiftId)}
            slotsLength={slots.length}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitDisabled={purchaseRecovery.view.busy||(!editingShiftId&&purchaseRecovery.view.hasRecovery)}
            submitLabel={isNewFtpt&&purchaseRecovery.view.capability!=='disabled'?'Review purchase':undefined}
          >
            {renderStepContent(activeStep)}
            {activeStep === steps.length - 1 && (!isNewFtpt||purchaseRecovery.view.capability==='disabled') && <PostShiftFeePreview pharmacyId={pharmacyId}
              employmentType={employmentType} dates={expandedSlots.map(slot => slot.date)} editingShiftId={editingShiftId}
              scopeKey={`${user?.id ?? 'anonymous'}:${activePersona ?? ''}:${scopedPharmacyId ?? ''}`} />}
          </PostShiftWizardShell>
        </Paper>
        <Snackbar open={snackbar.open} autoHideDuration={4000} onClose={() => setSnackbar(s => ({ ...s, open: false }))}>
          <Alert onClose={() => setSnackbar(s => ({ ...s, open: false }))} severity={snackbar.severity} sx={{ width: '100%' }}>{snackbar.message}</Alert>
        </Snackbar>
      </Container>
  );
};

export default PostShiftForm;
