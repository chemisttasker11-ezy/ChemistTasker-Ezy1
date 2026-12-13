import PrivatePostingDrafts from './PrivatePostingDrafts';
import { saveFormOnSessionExpiry, sessionExpiryFormIdentity, takeSessionExpiryForm } from '../../landing_next/shared/browser-session';
import PostingPatterns from './PostingPatterns';
import { formatPharmacyShiftInstant, formatPharmacyWallMinute, remainingWorkStartInstant, regionalEscalationChoices, pharmacistAdvertisingMessage, getPharmacyById, refusedPublicPharmacistAdvertising } from '@chemisttasker/shared-core';
import { isPostingPurchaseId, privatePostingDrafts, capturePrivatePostingDraft, privatePostingAutomaticWidening, PRIVATE_POSTING_FIELDS, createBrowserPostingPurchaseRecoveryStore, getApiConfig, postingPurchaseDraftSignature, postingPurchaseSelection, restorePrivatePostingDraft, inspectPrivateDraftRecovery, type PrivatePostingDraftWrite, type PrivatePostingDraft, type PostingCopySeed, type PostingPatternSettings, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { usePostingPurchase } from './usePostingPurchase';
import PostingPurchasePanel from './PostingPurchasePanel';
import { useShiftDescriptionTemplate } from './useShiftDescriptionTemplate';
import { buildPostingPurchasePayload, buildShiftPostingPayload, buildShiftPostingPreview, validateShiftPostingDraft, locumPharmacistRateError, haveShiftPostingSlotRatesChanged, getShiftPostingOwnerAdjustedRate, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { useShiftPricing } from './useShiftPricing';
import { useShiftTimetable } from './useShiftTimetable';
import { normalizeWorkloadTags, pharmacySoftwareDefaults, mergeSoftwareDefaults, type SupportEntry } from '@chemisttasker/shared-core';
import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
import { normalizeShiftRequirements, canNotifyShiftChainMembers, isPrivateShiftBooking, automaticShiftEscalationDates, intersectNamedPatternAudience, namedPatternAutomaticIssue, namedPatternAutomaticDates, type ShiftEscalationPlan } from '@chemisttasker/shared-core';
import React, { useCallback, useState, useEffect, useMemo, useRef, type SetStateAction } from 'react';
import {
  Container,
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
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
import PostShiftVisibilityStep, { postingAudienceLabel, wideningInstantMs } from './PostShiftVisibilityStep';
import PostShiftPayStep from './PostShiftPayStep';
import PostShiftTimetableStep from './PostShiftTimetableStep';
import PostShiftFeePreview from './PostShiftFeePreview';

import {
  type PharmacyOption,
  type SlotEntry,
  toRateInputString,
  getSlotRateValue,
  firstPresent,
  formatPostShiftError,
  normalizePrefillRole,
  ORG_ROLE_VALUES,
  readPostShiftPrefill,
} from './helpers';

export type PostShiftFormProps = {
  onCompleted?: () => void;
  /** Signed-in user from the host app's auth context. */
  user: { id?: number | string; role?: string; memberships?: any[] } | null | undefined;
  activePersona?: string | null;
  activeAdminPharmacyId?: number | null;
  postingSurface?: PostingPurchaseSurface | null;
  copy?: { pharmacyId: number; isCurrent: () => boolean; load: () => Promise<PostingCopySeed & { settings?: PostingPatternSettings; eligibleAudience?: string[] }>;  startBlank: () => void; origin?: 'history' | 'pattern' };
  patterns?: { canManage: (site: number) => boolean; hrefFor: (site: number, id: string) => string };
  onStartNewPosting?: () => void;
  pharmacyDetailsHref?: (id: number) => string | undefined;
  navigate: (to: string | number) => void;
  search: string;
  isDarkMode: boolean;
  apiClient: AxiosInstance;
  /** Page heading in the host app's style; omitted when embedded. */
  renderHeader: (title: string, subtitle: string) => React.ReactNode;
  /** Job board card for the draft; adds a Review step before posting. */
  renderPreview?: (draft: Shift) => React.ReactNode;
};

type WideningNoticeChoices = NonNullable<ShiftPostingDraft['wideningNoticeEdits']>;

type InterruptedPosting = {
  version: 1;
  apiOrigin: string;
  pharmacyId: number;
  workspace?: string;
  baseline?: string;
  savedSeed?: { id: string; revision: number };
  draftWrite?: PrivatePostingDraftWrite;
  editNotices?: WideningNoticeChoices;
  payload: PrivatePostingDraft['payload'];
  step: number;
  escalationPlan: ShiftEscalationPlan;
  timetable: Pick<ReturnType<typeof useShiftTimetable>, 'slotDate' | 'slotStartTime' | 'slotEndTime' | 'isRecurring' |
    'recurringDays' | 'recurringEndDate' | 'selectedDates' | 'selectedDateTimes' | 'calendarView'> & { dateEdit?: { original: SlotEntry; index: number } };
};

const expiryStringFields = new Set([
  'roleNeeded', 'employmentType', 'description', 'vacancyCount', 'rateType', 'ownerBonus', 'paymentPreference',
  'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning', 'rateLateNight',
  'ftptPayMode', 'minHourly', 'maxHourly', 'minAnnual', 'maxAnnual', 'superPercent', 'visibility', 'escalationRegion',
]);
const expiryStringLists = new Set(['workloadTags', 'mustHave', 'niceToHave']);
const expiryRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const expiryDay = (value: unknown) => typeof value === 'string' && /^(?:\d{4}-\d{2}-\d{2})?$/.test(value);
const expiryClock = (value: unknown) => typeof value === 'string' && /^(?:(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(value);
const expiryDays = (value: unknown) => Array.isArray(value) && value.length <= 7
  && value.every(day => Number.isInteger(day) && day >= 0 && day <= 6);
const expirySlot = (row: unknown) => expiryRecord(row) && expiryDay(row.date)
  && expiryClock(row.startTime) && expiryClock(row.endTime) && typeof row.isRecurring === 'boolean'
  && expiryDays(row.recurringDays) && expiryDay(row.recurringEndDate);
const expiryNoticeKeys = new Set(['notifyPharmacyStaff', 'notifyFavoriteStaff', 'notifyChainMembers']);
const expiryTiers = new Set(['LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM']);

/** Session data is a convenience, not a role, workspace or purchase record. */
function validInterruptedPosting(draft: InterruptedPosting): boolean {
  const { payload, step, escalationPlan: plan, timetable: time } = draft;
  const write = draft.draftWrite;
  if (write !== undefined) {
    if (!expiryRecord(write) || Object.keys(write).sort().join(',') !== 'expected_revision,id,payload,pharmacy_id'
      || !isPostingPurchaseId(write.id) || write.pharmacy_id !== draft.pharmacyId
      || !Number.isSafeInteger(write.expected_revision) || write.expected_revision < 0 || !expiryRecord(write.payload)) return false;
    const { automaticWidening, ...writePayload } = write.payload;
    if (automaticWidening !== undefined && (!privatePostingAutomaticWidening(automaticWidening)
      || Object.keys(writePayload.escalationDates ?? {}).length)) return false;
    if (!validInterruptedPosting({ ...draft, draftWrite: undefined, payload: writePayload })) return false;
  }
  if (!expiryRecord(payload) || typeof payload.roleNeeded !== 'string' || typeof payload.employmentType !== 'string'
    || !Number.isInteger(step) || step < 0 || step > (['LOCUM', 'CASUAL'].includes(payload.employmentType) ? 5 : 4)
    || !expiryRecord(plan) || !['off', 'auto', 'custom'].includes(plan.mode)
    || !Number.isInteger(plan.everyHours) || ![12, 24, 48].includes(plan.everyHours)) return false;
  const knownFields = new Set<string>(PRIVATE_POSTING_FIELDS);
  for (const [key, item] of Object.entries(payload as Record<string, unknown>)) {
    if (!knownFields.has(key)) return false;
    if (expiryStringFields.has(key)) { if (typeof item !== 'string') return false; }
    else if (expiryStringLists.has(key)) {
      if (!Array.isArray(item) || !item.every(entry => typeof entry === 'string')) return false;
    } else if (key === 'dedicatedUserId') { if (item !== null) return false; }
    else if (key === 'slotRateRows') {
      if (!Array.isArray(item) || !item.every(row => expiryRecord(row) && typeof row.rate === 'string'
        && typeof row.dirty === 'boolean')) return false;
    } else if (key === 'slots') {
      if (!Array.isArray(item) || !item.every(expirySlot)) return false;
    } else if (key === 'supportOnShift') {
      if (!Array.isArray(item) || !item.every(row => expiryRecord(row) && typeof row.role === 'string'
        && typeof row.count === 'number' && Number.isInteger(row.count) && row.count >= 0 && row.count <= 1000)) return false;
    } else if (key === 'escalationDates') {
      if (!expiryRecord(item) || !Object.entries(item).every(([tier, when]) => expiryTiers.has(tier)
        && (when === null || when === '' || typeof when === 'string' && wideningInstantMs(when) !== null))) return false;
    } else if (typeof item !== 'boolean') return false;
  }
  return expiryRecord(time) && expiryDay(time.slotDate) && expiryClock(time.slotStartTime) && expiryClock(time.slotEndTime)
    && typeof time.isRecurring === 'boolean' && expiryDays(time.recurringDays) && expiryDay(time.recurringEndDate)
    && Array.isArray(time.selectedDates) && time.selectedDates.every(expiryDay)
    && expiryRecord(time.selectedDateTimes) && Object.entries(time.selectedDateTimes).every(([day, value]) =>
      expiryDay(day) && expiryRecord(value) && expiryClock(value.startTime) && expiryClock(value.endTime))
    && ['month', 'week', 'day'].includes(time.calendarView)
    && (time.dateEdit === undefined || (expiryRecord(time.dateEdit) && expirySlot(time.dateEdit.original) && Boolean(time.dateEdit.original.date)
      && Number.isSafeInteger(time.dateEdit.index) && time.dateEdit.index >= 0 && time.dateEdit.index <= (payload.slots?.length ?? 0)));
}

async function recoveryBaseline(value: unknown): Promise<string | null> {
  try {
    const bytes = new TextEncoder().encode(postingPurchaseDraftSignature(value));
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

/** The whole Post shift wizard, shared by Vite and Next; the hosts only supply routing, auth, API and header. */
const PostShiftForm: React.FC<PostShiftFormProps> = ({
  onCompleted, user, activePersona, activeAdminPharmacyId, postingSurface = null, copy, patterns, onStartNewPosting, pharmacyDetailsHref, navigate, search, isDarkMode, renderHeader, renderPreview,
}) => {


  const scopedPharmacyId =
    activePersona === "admin" && typeof activeAdminPharmacyId === "number"
      ? activeAdminPharmacyId
      : null;

  const params = new URLSearchParams(search);
  const adminRedirectBase = scopedPharmacyId != null ? `/dashboard/admin/${scopedPharmacyId}` : null;
  const editingShiftId = params.get('edit');
  const copySite = copy && !editingShiftId ? copy.pharmacyId : null;
  const patternSeed = copy?.origin === 'pattern';
  const lockedPharmacyId = scopedPharmacyId ?? copySite;
  const roleEditScope = JSON.stringify([user?.id, activePersona, scopedPharmacyId, editingShiftId]);
  const noticeSessionGeneration = getApiConfig().getSessionGeneration?.();
  const noticeOrigin = getApiConfig().baseURL;
  const noticeReadScope = JSON.stringify([roleEditScope, postingSurface, noticeSessionGeneration, noticeOrigin]);
  const [editBaseline, setEditBaseline] = useState<{ scope: string; site: number; hash: string } | null>(null);
  const roleEditScopeRef = useRef(roleEditScope);
  roleEditScopeRef.current = roleEditScope;
  const [lockedRoleScope, setLockedRoleScope] = useState<string | null>(null);
  const roleLocked = editingShiftId != null && lockedRoleScope === roleEditScope;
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
  const pharmacyListScope = JSON.stringify([roleEditScope, lockedPharmacyId]);
  const [loadedPharmacyListScope, setLoadedPharmacyListScope] = useState<string | null>(null);
  const pharmaciesLoading = loadedPharmacyListScope !== pharmacyListScope;
  const [pharmacyId, setPharmacyId] = useState<number | ''>(() =>
    lockedPharmacyId ?? ''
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
  const [patternNeedsAudience, setPatternNeedsAudience] = useState(false);
  const [patternEligibleTiers, setPatternEligibleTiers] = useState<string[] | null>(null);
  const [patternSettingNotice, setPatternSettingNotice] = useState('');
  const [escalationDates, setEscalationDates] = useState<Record<string, string>>({});
  const [storedWidening, setStoredWidening] = useState<{ scope: string; pharmacyId: number; dates: Record<string, string> } | null>(null);
  const [pendingManualWidening, setPendingManualWidening] = useState<{ site: string; edits: Record<string, string> } | null>(null);
  const [authoredManualWidening, setAuthoredManualWidening] = useState<Record<string, { site: string; instant: string }>>({});
  const [requiresRelativeWideningReview, setRequiresRelativeWideningReview] = useState(false);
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
  const [draftNoticesReset, setDraftNoticesReset] = useState(false);
  const draftNoticeGeneration = useRef(0);
  const [storedEditNotices, setStoredEditNotices] = useState<{ scope: string; pharmacyId: number; choices: WideningNoticeChoices } | null>(null);
  const [editedNotices, setEditedNotices] = useState<{ scope: string; choices: WideningNoticeChoices } | null>(null);

  // --- UI State ---
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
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
  const { slots, setSlots, privateDateEdit, setPrivateDateEdit, clearPrivateDateEdit, keepOriginalDate, slotDate, setSlotDate, slotStartTime, setSlotStartTime, slotEndTime, setSlotEndTime, isRecurring, setIsRecurring, recurringDays, setRecurringDays, recurringEndDate, setRecurringEndDate, selectedDates, setSelectedDates, selectedDateTimes, setSelectedDateTimes, calendarView, setCalendarView, timetableError, setTimetableError, todayStart, calendarNow, setCalendarDate, minCalendarDate, maxCalendarDate, safeCalendarDate, calendarTimeBounds, expandedSlots, calendarEvents, selectedDateSet, getDefaultTimesForDate, slotDateHours, closedSelectedDates, mergeSelectedDates, eventStyleGetter, dayPropGetter, handleAddManualSlot, handleAddSelectedDate, handleAddAllSelectedDates, handleEditSlot } = useShiftTimetable({ selectedPharmacy, editingShiftId, showSnackbar });

  const { rateType, setRateType, paymentPreference, setPaymentPreference, rateWeekday, setRateWeekday, rateSaturday, setRateSaturday, rateSunday, setRateSunday, ratePublicHoliday, setRatePublicHoliday, rateEarlyMorning, setRateEarlyMorning, rateLateNight, setRateLateNight, savingPharmacyRates, slotRateRows, setSlotRateRows, ownerBonus, setOwnerBonus, ftptPayMode, setFtptPayMode, minHourly, setMinHourly, maxHourly, setMaxHourly, minAnnual, setMinAnnual, maxAnnual, setMaxAnnual, superPercent, setSuperPercent, locumSuperIncluded, setLocumSuperIncluded, handleSlotRateChange, handleSavePharmacyRateDefaults, restoreSavedPricing, pricingDefaultsReady } = useShiftPricing({ employmentType, pharmacyId, roleNeeded, expandedSlots, selectedPharmacy, editingShiftId, setPharmacies, showSnackbar });

  const { descriptionTemplate, descriptionTemplateLoading, descriptionTemplateError, descriptionTemplateSaving, descriptionTemplateDeleting, retryDescriptionTemplate, handleUseDescriptionTemplate, handleSaveDescriptionTemplate, handleDeleteDescriptionTemplate, setDescriptionTemplateAutoAppliedKey } = useShiftDescriptionTemplate({ scopeKey: roleEditScope, pharmacyId, roleNeeded, editingShiftId, description, setDescription, showSnackbar });

  const [copySiteStatus, setCopySiteStatus] = useState<'checking' | 'matched' | 'missing'>('checking');

  // --- Data Loading ---
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      let loadedPharmacies: PharmacyOption[] = [];
      try {
        const list = await fetchPharmaciesService({});
        loadedPharmacies = (
          lockedPharmacyId != null
            ? list.filter((item: PharmacyOption) => Number(item.id) === lockedPharmacyId)
            : list
        ) as PharmacyOption[];
        if (!cancelled) {
          setPharmacies(loadedPharmacies);
          if (!editingShiftId && !prefillPharmacyId && lockedPharmacyId == null && loadedPharmacies.length > 0) {
            setPharmacyId((current) => current || Number(loadedPharmacies[0].id));
          }
        }
      } catch {
        if (!cancelled) {
          setPharmacies([]);
          showSnackbar('Failed to load pharmacies', 'error');
        }
      } finally {
        if (!cancelled) setLoadedPharmacyListScope(pharmacyListScope);
      }

      if (!cancelled && copySite !== null) {
        setCopySiteStatus(loadedPharmacies.some(item => Number(item.id) === copySite) ? 'matched' : 'missing');
      }
      if (editingShiftId) {
        try {
          const detail = await fetchWorkerShiftDetailService(Number(editingShiftId));
          if (cancelled || roleEditScopeRef.current !== roleEditScope) return;
          const detailPharmacyId =
            detail.pharmacy ?? detail.pharmacyId ?? detail.pharmacyDetail?.id ?? null;
          if (scopedPharmacyId != null && detailPharmacyId !== scopedPharmacyId) {
            showSnackbar('You do not have access to this shift.', 'error');
            navigate(-1);
            return;
          }
          if (getApiConfig().baseURL === noticeOrigin && getApiConfig().getSessionGeneration?.() === noticeSessionGeneration) {
            setStoredEditNotices(detail.wideningNoticeChoices !== undefined && Number(detail.id) === Number(editingShiftId)
              && Number(detailPharmacyId) > 0
              ? { scope: noticeReadScope, pharmacyId: Number(detailPharmacyId), choices: detail.wideningNoticeChoices } : null);
          }
          setLockedRoleScope(Number(detail.id) === Number(editingShiftId)
            && detail.roleChangeRequiresNewPost === true ? roleEditScope : null);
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
          setPendingManualWidening(null);
          setAuthoredManualWidening({});
          const storedDates = {
            LOCUM_CASUAL: detail.escalateToLocumCasual ?? '',
            OWNER_CHAIN: detail.escalateToOwnerChain ?? '',
            REGION: detail.escalateToRegion ?? '',
            ORG_CHAIN: detail.escalateToOrgChain ?? '',
            PLATFORM: detail.escalateToPlatform ?? '',
          };
          setEscalationDates(storedDates);
          setStoredWidening({ scope: roleEditScope, pharmacyId: Number(detailPharmacyId), dates: storedDates });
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
          void recoveryBaseline(detail).then(hash => {
            if (hash && Number(detail.id) === Number(editingShiftId) && !cancelled
              && roleEditScopeRef.current === roleEditScope && getApiConfig().baseURL === noticeOrigin
              && getApiConfig().getSessionGeneration?.() === noticeSessionGeneration) {
              setEditBaseline({ scope: noticeReadScope, site: Number(detailPharmacyId), hash });
            }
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
  }, [editingShiftId, scopedPharmacyId, lockedPharmacyId, copySite, roleEditScope, pharmacyListScope, noticeReadScope, noticeSessionGeneration, noticeOrigin, navigate]);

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

    if (copySite !== null || !hasPrefill || editingShiftId || prefillAppliedFor === prefillSignature) {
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
  }, [copySite, hasPrefill, editingShiftId, prefillAppliedFor, prefillPharmacyId, prefillRoleNeeded, prefillDate, prefillDatesParam, prefillStartTime, prefillEndTime, prefillVisibility, prefillEmploymentType, prefillDedicatedUser, scopedPharmacyId, slotStartTime, slotEndTime]);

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
    return patternSeed && patternEligibleTiers !== null
      ? tiers.filter(tier => patternEligibleTiers.includes(tier)) : tiers;
  }, [pharmacyId, pharmacies, patternSeed, patternEligibleTiers]);

  useEffect(() => {
    if (allowedVis.length === 0) return;
    if (isPrivateBooking && allowedVis.includes('LOCUM_CASUAL')) {
      if (visibility !== 'LOCUM_CASUAL') {
        setVisibility('LOCUM_CASUAL');
      }
      return;
    }
    if (patternSeed && patternNeedsAudience) return;
    if (patternSeed && visibility && !allowedVis.includes(visibility)) {
      setVisibility(''); setPatternNeedsAudience(true); return;
    }
    if (!allowedVis.includes(visibility)) {
      setVisibility(allowedVis[0]);
    }
  }, [allowedVis, visibility, isPrivateBooking, patternSeed, patternNeedsAudience]);

  const regionalChoices = regionalEscalationChoices(selectedPharmacy);
  const regionalChoiceKey = regionalChoices.join('|');
  useEffect(() => { setEscalationRegion(current => regionalChoices.includes(current) ? current : ''); }, [pharmacyId, regionalChoiceKey]);
  const escalationTierKey = allowedVis.join(',');
  useEffect(() => {
    if (!patternSeed && !requiresRelativeWideningReview && escalationPlan.mode === 'auto' && !isPrivateBooking) {
      setEscalationDates(automaticShiftEscalationDates(allowedVis, visibility, escalationPlan.everyHours));
      setAuthoredManualWidening({});
    }
  }, [escalationTierKey, visibility, escalationPlan.mode, escalationPlan.everyHours, isPrivateBooking, patternSeed, requiresRelativeWideningReview]); // eslint-disable-line react-hooks/exhaustive-deps

  const originalEditNotices = editingShiftId && storedEditNotices?.scope === noticeReadScope ? storedEditNotices : null;
  const canEditWideningNotices = Boolean(originalEditNotices && postingSurface && !isEmbedded && !isPrivateBooking
    && !pharmaciesLoading && selectedPharmacy && pharmacyId === originalEditNotices.pharmacyId
    && patterns?.canManage(originalEditNotices.pharmacyId));
  const showNotifyPharmacyStaff = !isPrivateBooking && (editingShiftId ? canEditWideningNotices && allowedVis.includes(visibility)
    : ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'].includes(visibility));
  const noticeTiers = isEmbedded ? [visibility] : allowedVis.slice(Math.max(0, allowedVis.indexOf(visibility)));
  const showNotifyFavoriteStaff = showNotifyPharmacyStaff && noticeTiers.some(tier => tier !== 'FULL_PART_TIME');
  const showNotifyChainMembers = showNotifyPharmacyStaff && noticeTiers.some(tier => canNotifyShiftChainMembers(allowedVis, tier));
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
  // Permanent work has no date editor, so an open edit falls back to its original date.
  useEffect(() => {
    if (!isLocumLike && privateDateEdit) keepOriginalDate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocumLike, privateDateEdit]);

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


  const patternReviewProblem = (patternSeed || requiresRelativeWideningReview && escalationPlan.mode === 'auto') ? (!allowedVis.includes(visibility)
    ? 'Choose who sees this shift first.'
    : visibility === 'REGION' && !regionalChoices.includes(escalationRegion)
      ? 'Choose a current organisation region.'
      : pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, visibility)
        || (escalationPlan.mode === 'auto'
          ? namedPatternAutomaticIssue(allowedVis, visibility, regionalChoices.includes(escalationRegion) ? escalationRegion : '',
            pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, 'PLATFORM')) : '')) : '';
  const patternAuto = (patternSeed || requiresRelativeWideningReview) && escalationPlan.mode === 'auto' && !isPrivateBooking;
  const patternScheduleKey = patternAuto && !patternReviewProblem && (!isLocumLike || slots.length > 0)
    ? JSON.stringify([pharmacyId, roleNeeded, employmentType, visibility, escalationRegion, escalationTierKey, escalationPlan.everyHours, slots]) : '';
  const [patternSchedule, setPatternSchedule] = useState<{ key: string; dates: Record<string, string> } | null>(null);
  const patternScheduleCurrent = Boolean(patternScheduleKey && patternSchedule?.key === patternScheduleKey);
  const patternReviewZone = selectedPharmacy?.resolvedTimezone ?? selectedPharmacy?.timezone;
  const patternReviewRows = patternScheduleCurrent && patternSchedule
    ? Object.entries(patternSchedule.dates).map(([tier, instant]) => ({ tier, time: formatPharmacyShiftInstant(instant, patternReviewZone) }))
    : [];
  const patternReviewTimesVisible = patternReviewRows.length > 0 && patternReviewRows.every(row => row.time !== null);
  const patternApprovalKey = patternSchedule && patternReviewTimesVisible
    ? JSON.stringify([patternSchedule.key, patternSchedule.dates, patternReviewZone]) : '';
  const [reviewedPatternScheduleKey, setReviewedPatternScheduleKey] = useState('');
  const patternScheduleReviewed = Boolean(patternApprovalKey && reviewedPatternScheduleKey === patternApprovalKey);
  const currentPatternApproval = useRef('');
  currentPatternApproval.current = patternScheduleReviewed ? patternApprovalKey : '';
  const onPatternReview = steps[activeStep]?.key === 'review';
  useEffect(() => {
    if (!patternScheduleKey || !onPatternReview || patternScheduleCurrent) return;
    setPatternSchedule({ key: patternScheduleKey, dates: namedPatternAutomaticDates(allowedVis, visibility, escalationPlan.everyHours) });
  }, [allowedVis, escalationPlan.everyHours, onPatternReview, patternScheduleCurrent, patternScheduleKey, visibility]);
  const wideningTimezone = selectedPharmacy?.resolvedTimezone ?? selectedPharmacy?.timezone;
  const wideningZoneAvailable = Boolean(wideningTimezone && formatPharmacyWallMinute('2000-01-01T00:00:00Z', wideningTimezone));
  const firstAudienceIndex = allowedVis.indexOf(visibility);
  const editableWideningTiers = useMemo(() => escalationPlan.mode === 'custom' && !isPrivateBooking && firstAudienceIndex >= 0
    ? allowedVis.slice(firstAudienceIndex + 1) : [], [allowedVis, escalationPlan.mode, firstAudienceIndex, isPrivateBooking]);
  const wideningSiteKey = JSON.stringify([roleEditScope, pharmacyId, wideningTimezone, getApiConfig().getSessionGeneration?.()]);
  const wideningSite = useRef({ key: wideningSiteKey, revision: 0 });
  if (wideningSite.current.key !== wideningSiteKey) {
    wideningSite.current = { key: wideningSiteKey, revision: wideningSite.current.revision + 1 };
  }
  const wideningEditSite = JSON.stringify([wideningSiteKey, wideningSite.current.revision]);
  // A newly chosen local time isn't portable to another site/time zone. Store
  // its provenance separately from loaded timestamps, and don't revive it if
  // the user switches away and back.
  const staleAuthoredTiers = new Set(Object.entries(authoredManualWidening)
    .filter(([tier, authored]) => authored.site !== wideningEditSite && escalationDates[tier] === authored.instant)
    .map(([tier]) => tier));
  const needsNewSiteTimes = editableWideningTiers.some(tier => staleAuthoredTiers.has(tier));
  const manualWallEdits = {
    ...Object.fromEntries(editableWideningTiers.filter(tier => staleAuthoredTiers.has(tier)).map(tier => [tier, ''])),
    ...(pendingManualWidening?.site === wideningEditSite
      ? Object.fromEntries(Object.entries(pendingManualWidening.edits).filter(([tier]) => editableWideningTiers.includes(tier))) : {}),
  };
  useEffect(() => {
    setPendingManualWidening(current => {
      if (!current || current.site !== wideningEditSite) return null;
      const entries = Object.entries(current.edits).filter(([tier]) => editableWideningTiers.includes(tier));
      if (entries.length === Object.keys(current.edits).length) return current;
      return entries.length > 0 ? { site: current.site, edits: Object.fromEntries(entries) } : null;
    });
  }, [editableWideningTiers, wideningEditSite]);
  // A hidden legacy wall time was never resolved to an instant; do not send it
  // to the server for implicit conversion. Keep already-recorded instants exact.
  const effectiveEscalationDates = patternAuto ? (patternScheduleCurrent && patternSchedule ? patternSchedule.dates : {})
    : Object.fromEntries(Object.entries(escalationDates).filter(([tier, stamp]) =>
      !staleAuthoredTiers.has(tier) && (escalationPlan.mode !== 'custom'
        || !stamp || editableWideningTiers.includes(tier) || wideningInstantMs(stamp) !== null)));
  const hasUncommittedManualTime = Object.keys(manualWallEdits).length > 0;
  const manuallyScheduled = escalationPlan.mode === 'custom' ? Object.entries(effectiveEscalationDates).filter(([, stamp]) => Boolean(stamp)) : [];
  const retainsStoredInstants = editingShiftId != null && storedWidening?.scope === roleEditScope
    && storedWidening.pharmacyId === Number(pharmacyId)
    && manuallyScheduled.every(([tier, stamp]) => wideningInstantMs(stamp) !== null && stamp === storedWidening.dates[tier]);
  const manualOrder = allowedVis.slice(allowedVis.indexOf(visibility) + 1)
    .map(tier => wideningInstantMs(effectiveEscalationDates[tier])).filter((instant): instant is number => instant !== null);
  const manualEscalationProblem = !wideningZoneAvailable && (hasUncommittedManualTime
    || (manuallyScheduled.length > 0 && !retainsStoredInstants)
    || (escalationPlan.mode === 'auto' && !patternAuto && !isPrivateBooking))
    ? 'Check the pharmacy’s time zone before choosing a widening time.'
    : needsNewSiteTimes ? 'Choose or clear the widening times again for this pharmacy.'
      : hasUncommittedManualTime ? 'Choose another time. This local time is invalid or occurs twice in the pharmacy’s time zone.'
      : manuallyScheduled.some(([, stamp]) => wideningInstantMs(stamp) === null)
        ? 'Check each saved widening time. Choose it again or clear it before continuing.' : '';
  const manualEscalationOutOfOrder = escalationPlan.mode === 'custom'
    && manualOrder.some((instant, index) => index > 0 && instant <= manualOrder[index - 1]);
  const manualWideningScope = JSON.stringify([wideningEditSite, visibility, escalationTierKey, escalationPlan.mode, isPrivateBooking]);
  const currentManualWideningScope = useRef(manualWideningScope);
  currentManualWideningScope.current = manualWideningScope;
  const manualScheduleKey = !isPrivateBooking && escalationPlan.mode !== 'off' && !patternAuto
    ? JSON.stringify([manualWideningScope, escalationRegion, escalationPlan, escalationDates]) : '';
  const liveManualSchedule = useRef({ key: manualScheduleKey, problem: manualEscalationProblem });
  liveManualSchedule.current = { key: manualScheduleKey, problem: manualEscalationProblem };
  function editManualWideningTime(tier: string, wall: string) {
    if (currentManualWideningScope.current !== manualWideningScope || !editableWideningTiers.includes(tier)) return;
    const previous = effectiveEscalationDates[tier];
    const instant = !wall ? '' : wideningTimezone && wideningInstantMs(previous) !== null
      && formatPharmacyWallMinute(previous, wideningTimezone) === wall ? previous
        : remainingWorkStartInstant(wall, wideningTimezone ?? '');
    if (instant === null) {
      setPendingManualWidening(current => ({
        site: wideningEditSite,
        edits: { ...(current?.site === wideningEditSite ? current.edits : {}), [tier]: wall },
      }));
      return;
    }
    setPendingManualWidening(current => {
      if (current?.site !== wideningEditSite) return current;
      const edits = { ...current.edits };
      delete edits[tier];
      return Object.keys(edits).length > 0 ? { site: wideningEditSite, edits } : null;
    });
    if (instant !== previous) {
      setAuthoredManualWidening(current => {
        const next = { ...current };
        if (instant) next[tier] = { site: wideningEditSite, instant };
        else delete next[tier];
        return next;
      });
    }
    setEscalationDates(current => ({ ...current, [tier]: instant }));
  }
  const ensureManualEscalation = () => {
    const latest = liveManualSchedule.current;
    const problem = latest.problem || (latest.key !== manualScheduleKey ? 'The widening times changed. Check them before continuing.' : '');
    if (!problem) return true;
    showSnackbar(problem, 'error');
    return false;
  };
  const ensurePatternReview = () => {
    if (patternReviewProblem) { showSnackbar(patternReviewProblem, 'error'); return false; }
    if (patternAuto && (!onPatternReview || !patternScheduleCurrent)) {
      showSnackbar('Review the new dates and automatic widening times before posting.', 'error'); return false;
    }
    if (patternAuto && Object.values(effectiveEscalationDates).some(stamp => dayjs(stamp).isBefore(dayjs()))) {
      setReviewedPatternScheduleKey(''); setPatternSchedule(null);
      showSnackbar('The automatic times have expired. Check the updated times before continuing.', 'error'); return false;
    }
    if (patternAuto && !patternReviewTimesVisible) {
      showSnackbar('Check the pharmacy’s time zone before continuing.', 'error'); return false;
    }
    if (patternAuto && (!patternApprovalKey || currentPatternApproval.current !== patternApprovalKey)) {
      showSnackbar('Confirm the widening audiences and times in Review before continuing.', 'error'); return false;
    }
    return true;
  };

  const noticeEditScope = JSON.stringify([noticeReadScope, wideningEditSite]);
  const editNoticeValues = editedNotices?.scope === noticeEditScope ? editedNotices.choices : {};
  const noticeFlags = { notifyPharmacyStaff: showNotifyPharmacyStaff, notifyFavoriteStaff: showNotifyFavoriteStaff, notifyChainMembers: showNotifyChainMembers };
  const liveNoticeEdit = useRef({ scope: noticeEditScope, flags: noticeFlags, allowed: canEditWideningNotices });
  liveNoticeEdit.current = { scope: noticeEditScope, flags: noticeFlags, allowed: canEditWideningNotices };
  const canUseEditNotices = () => Boolean(liveNoticeEdit.current.scope === noticeEditScope && liveNoticeEdit.current.allowed
    && originalEditNotices && patterns?.canManage(originalEditNotices.pharmacyId)
    && getApiConfig().baseURL === noticeOrigin && getApiConfig().getSessionGeneration?.() === noticeSessionGeneration);
  const resolveEditNotice = (key: keyof WideningNoticeChoices) =>
    editNoticeValues[key] ?? originalEditNotices?.choices[key] ?? false;
  const setEditNotice = (key: keyof WideningNoticeChoices) => (value: boolean | ((current: boolean) => boolean)) => {
    if (!canUseEditNotices() || !liveNoticeEdit.current.flags[key]) return;
    setEditedNotices(current => {
      const choices = current?.scope === noticeEditScope ? current.choices : {};
      const next = typeof value === 'function' ? value(choices[key] ?? originalEditNotices?.choices[key] ?? false) : value;
      return { scope: noticeEditScope, choices: { ...choices, [key]: next } };
    });
  };
  const legalEditNoticePatch = (): WideningNoticeChoices | undefined => {
    if (!canUseEditNotices()) return undefined;
    const patch: WideningNoticeChoices = {};
    for (const key of Object.keys(noticeFlags) as (keyof WideningNoticeChoices)[]) {
      const value = editNoticeValues[key];
      if (liveNoticeEdit.current.flags[key] && typeof value === 'boolean') patch[key] = value;
    }
    return Object.keys(patch).length ? patch : undefined;
  };
  const postingDraft = (): ShiftPostingDraft => ({ pharmacyId, roleNeeded, employmentType, description, vacancyCount, workloadTags, supportOnShift, mustHave, niceToHave, dedicatedUserId, singleUserOnly, rateType, ownerBonus, paymentPreference, locumSuperIncluded, rateWeekday, rateSaturday, rateSunday, ratePublicHoliday, rateEarlyMorning, rateLateNight, ftptPayMode, minHourly, maxHourly, minAnnual, maxAnnual, superPercent, slots, expandedSlots, slotRateRows, canPostAnonymously, showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, notifyPharmacyStaff, notifyFavoriteStaff, notifyChainMembers, hasTravel, hasAccommodation, isUrgent, flexibleTiming, visibility, escalationRegion, escalationDates: effectiveEscalationDates, editingShiftId, wideningNoticeEdits: legalEditNoticePatch(), postAnonymously, slotsModified: areSlotsModified(), ratesModified: areRatesModified() });
  const purchaseDraftRef = useRef<PrivatePostingDraft | null>(null);
  const privateDraftWriteRef = useRef<PrivatePostingDraftWrite | null>(null);
  const [, refreshPrivateDraftWrite] = useState(0);
  const notifyPrivateDraftWrite = () => refreshPrivateDraftWrite(value => value + 1);
  const purchaseDraftScope = JSON.stringify([roleEditScope, postingSurface, pharmacyId, noticeOrigin, noticeSessionGeneration]);
  const purchaseDraftScopeRef = useRef(purchaseDraftScope);
  if (purchaseDraftScopeRef.current !== purchaseDraftScope) { purchaseDraftRef.current = null; privateDraftWriteRef.current = null; purchaseDraftScopeRef.current = purchaseDraftScope; }
  const purchasePayload = buildPostingPurchasePayload(postingDraft());
  // Keep issued recovery untouched, but do not confirm a fresh quote with unreviewed widening times.
  const formSignature = manualEscalationProblem ? 'manual-widening-needs-review'
    : patternAuto
      ? (onPatternReview && patternScheduleReviewed
        ? postingPurchaseDraftSignature({ posting: purchasePayload, pharmacyTimeZoneReview: patternApprovalKey })
        : 'widening-times-need-review')
      : postingPurchaseDraftSignature(purchasePayload);
  const isNewFtpt = !editingShiftId && ['FULL_TIME', 'PART_TIME'].includes(employmentType);
  const [copyState, setCopyState] = useState<'waiting' | 'applied' | 'blocked'>('waiting');
  const [copyError, setCopyError] = useState('');
  const [canStartBlank, setCanStartBlank] = useState(false);
  const [reviewEarlierPosting, setReviewEarlierPosting] = useState(false);
  const [copyCasual, setCopyCasual] = useState(false);
  const [freshSavedDraft, setFreshSavedDraft] = useState<PrivatePostingDraft | null>(null);
  const [freshWriteBlocked, setFreshWriteBlocked] = useState(false);
  const freshWriteBlockedRef = useRef(false);
  const trackFreshWrite = (blocked: boolean) => {
    freshWriteBlockedRef.current = blocked;
    setFreshWriteBlocked(blocked);
  };
  const [seedBaseline, setSeedBaseline] = useState<string | null>(null);
  const [freshCopyDraftId, setFreshCopyDraftId] = useState<string | undefined>(() => copySite !== null ? globalThis.crypto?.randomUUID?.() : undefined);
  const copyBlocked = copySite !== null && copyState !== 'applied';
  const trackFreshDraft = (row: PrivatePostingDraft) => {
    if (row.id === freshCopyDraftId && row.pharmacy_id === copySite && copy?.isCurrent()
      && (purchaseDraftRef.current?.revision ?? 0) < row.revision) {
      purchaseDraftRef.current = row;
      setFreshSavedDraft(row);
    }
  };
  const purchaseRecovery = usePostingPurchase({ userId:user?.id, pharmacyId, surface:postingSurface, enabled:!editingShiftId && !copyBlocked,
    applicable:isNewFtpt, search, formSignature, freshCopyDraftId, onDraftSaved:row=>{
      if (freshCopyDraftId) trackFreshDraft(row);
      else purchaseDraftRef.current=row;
    } });

  const [priorClockWindows, setPriorClockWindows] = useState<PostingCopySeed['clockWindows']>([]);
  const copyEpoch = useRef(0), copyRunning = useRef<number | null>(null);
  useEffect(() => {
    const epoch = ++copyEpoch.current;
    return () => { if (copyEpoch.current === epoch) copyEpoch.current++; if (copyRunning.current === epoch) copyRunning.current = null; };
  }, []);
  useEffect(() => {
    if (!copy || copySite === null || copyState !== 'waiting' || copySiteStatus === 'checking'
      || copyRunning.current === copyEpoch.current || !copy.isCurrent()) return;
    const epoch = copyEpoch.current;
    const scopeCurrent = () => copyEpoch.current === epoch && copy.isCurrent();
    const fail = (message: string) => {
      if (scopeCurrent()) { setCopyError(message); setCopyState('blocked'); }
    };
    if (!freshCopyDraftId) { fail('This browser cannot safely open a new copy.'); return; }
    if (copySiteStatus !== 'matched' || pharmacyId !== copySite || lockedPharmacyId !== copySite || !postingSurface || user?.id == null) {
      fail('The selected pharmacy is not available for this new draft.'); return;
    }
    const recoveryMessage = patternSeed
      ? 'Review the existing posting purchase or unresolved draft before opening another draft. Nothing has been changed.'
      : 'Review the existing posting purchase or unresolved draft before copying another shift. Nothing has been changed.';
    const readOnlyRecovery = createBrowserPostingPurchaseRecoveryStore({
      environment: getApiConfig().baseURL, userId: user.id, pharmacyId: copySite, surface: postingSurface, platform: 'web',
    });
    const ensureAvailable = async () => {
      const record = await readOnlyRecovery.load();
      if (!scopeCurrent()) return false;
      if (record.pending || record.purchaseId || record.draftWrite) {
        setReviewEarlierPosting(true); fail(recoveryMessage); return false;
      }
      return true;
    };
    copyRunning.current = epoch;
    void (async () => {
      // This is inspection only: do not activate a recovery controller or
      // reconcile a previous write just because someone opens a new draft.
      try {
        if (!await ensureAvailable() || !scopeCurrent()) return;
        let seed: PostingCopySeed & { settings?: PostingPatternSettings; eligibleAudience?: string[] };
        try { seed = await copy.load(); }
        catch {
          if (scopeCurrent() && await ensureAvailable()) {
            setCanStartBlank(true);
            fail(patternSeed ? 'This shift pattern cannot be used here now. No old post or private draft was changed.'
              : 'This shift cannot be copied here now. No old post or private draft was changed.');
          }
          return;
        }
        if (!scopeCurrent() || !await ensureAvailable() || !scopeCurrent()) return;
        if (seed.pharmacyId !== copySite) { fail('This shift cannot be copied in the selected pharmacy.'); return; }
        const job = seed.job;
        setDescriptionTemplateAutoAppliedKey(`${copySite}:${job.roleNeeded}`);
        setRoleNeeded(job.roleNeeded);
        setEmploymentType(job.employmentType);
        setCopyCasual(job.employmentType === 'CASUAL');
        setDescription(job.description);
        setWorkloadTags(normalizeWorkloadTags(skillsRegistry as any, job.workloadTags));
        setSupportOnShift(job.supportOnShift);
        setMustHave(normalizeShiftRequirements(skillsRegistry as any, job.mustHave));
        setNiceToHave(normalizeShiftRequirements(skillsRegistry as any, job.niceToHave));
        setSingleUserOnly(job.singleUserOnly);
        setFlexibleTiming(job.flexibleTiming);
        const eligibleTiers = patternSeed ? intersectNamedPatternAudience(allowedVis, seed.eligibleAudience) : allowedVis;
        if (patternSeed) setPatternEligibleTiers(eligibleTiers);
        if (patternSeed && seed.settings) {
          const { pay, audience, automaticEscalation } = seed.settings;
          const notices: string[] = [];
          const locum = ['LOCUM', 'CASUAL'].includes(job.employmentType);
          const assign = (value: string | undefined, set: (value: string) => void) => { if (value !== undefined) set(value); };
          if (locum) {
            if (pay.paymentPreference === 'ABN' || pay.paymentPreference === 'TFN') setPaymentPreference(pay.paymentPreference);
            if (pay.locumSuperIncluded !== undefined) setLocumSuperIncluded(pay.locumSuperIncluded);
            if (job.roleNeeded === 'PHARMACIST') {
              const rates = [pay.rateWeekday, pay.rateSaturday, pay.rateSunday, pay.ratePublicHoliday, pay.rateEarlyMorning, pay.rateLateNight];
              if (pay.rateType || rates.some(rate => rate !== undefined)) restoreSavedPricing([], []);
              if (pay.rateType && ['FLEXIBLE', 'FIXED', 'PHARMACIST_PROVIDED'].includes(pay.rateType)) setRateType(pay.rateType);
              assign(pay.rateWeekday, setRateWeekday); assign(pay.rateSaturday, setRateSaturday); assign(pay.rateSunday, setRateSunday);
              assign(pay.ratePublicHoliday, setRatePublicHoliday); assign(pay.rateEarlyMorning, setRateEarlyMorning);
              assign(pay.rateLateNight, setRateLateNight);
              if (rates.some(rate => locumPharmacistRateError(job, rate))) {
                notices.push('A saved rate is below the current locum pharmacist minimum. Update it in Pay before posting.');
              }
            } else assign(pay.ownerBonus, setOwnerBonus);
          } else {
            if (pay.ftptPayMode === 'ANNUAL' || pay.ftptPayMode === 'HOURLY') setFtptPayMode(pay.ftptPayMode);
            assign(pay.minHourly, setMinHourly); assign(pay.maxHourly, setMaxHourly);
            assign(pay.minAnnual, setMinAnnual); assign(pay.maxAnnual, setMaxAnnual); assign(pay.superPercent, setSuperPercent);
          }
          const proposed = audience.visibility || eligibleTiers[0] || '';
          const region = audience.escalationRegion && regionalChoices.includes(audience.escalationRegion) ? audience.escalationRegion : '';
          const publicBlock = pharmacistAdvertisingMessage(selectedPharmacy, job.roleNeeded, 'PLATFORM');
          const anonymousAllowed = ['ORG_CHAIN', 'PLATFORM'].includes(proposed);
          const invalid = (Boolean(audience.visibility) && (!eligibleTiers.some(tier => tier === proposed)
              || (proposed === 'REGION' && !region) || (proposed === 'PLATFORM' && Boolean(publicBlock))))
            || (audience.postAnonymously === true && !anonymousAllowed);
          if (invalid) {
            setVisibility(''); setPatternNeedsAudience(true);
            notices.push('The saved starting audience is not currently available. Choose who sees this shift first.');
          } else if (audience.visibility) setVisibility(proposed);
          if (audience.escalationRegion && !region) notices.push('The saved organisation region is no longer available.');
          if (region) setEscalationRegion(region);
          if (!invalid) {
            if (anonymousAllowed && audience.postAnonymously !== undefined) setPostAnonymously(audience.postAnonymously);
            if (audience.notifyPharmacyStaff !== undefined) setNotifyPharmacyStaff(audience.notifyPharmacyStaff);
            const eligibleNoticeTiers = eligibleTiers.slice(eligibleTiers.indexOf(proposed));
            if (audience.notifyFavoriteStaff !== undefined) setNotifyFavoriteStaff(eligibleNoticeTiers.some(tier => tier !== 'FULL_PART_TIME') && audience.notifyFavoriteStaff);
            if (audience.notifyChainMembers !== undefined) setNotifyChainMembers(eligibleNoticeTiers.some(tier => canNotifyShiftChainMembers(eligibleTiers, tier)) && audience.notifyChainMembers);
          }
          if (automaticEscalation) {
            const issue = invalid ? 'Choose a current starting audience first.' : namedPatternAutomaticIssue(eligibleTiers, proposed, region, publicBlock);
            if (issue) notices.push(`Automatic widening was not restored. ${issue}`);
            else setEscalationPlan({ mode: 'auto', everyHours: automaticEscalation.everyHours });
          }
          setPatternSettingNotice(notices.join(' '));
        }
        setPriorClockWindows(seed.clockWindows);
        setCopyState('applied');
        void recoveryBaseline(seed).then(hash => { if (scopeCurrent()) setSeedBaseline(hash); });
      } catch {
        fail('Could not safely check for earlier posting recovery. No draft was changed.');
      } finally {
        if (copyRunning.current === epoch) copyRunning.current = null;
      }
    })();
  }, [copy, copySite, copySiteStatus, copyState, freshCopyDraftId, lockedPharmacyId, patternSeed, pharmacyId, postingSurface, user?.id, allowedVis, regionalChoiceKey, selectedPharmacy]);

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
      flexibleTiming: setFlexibleTiming, visibility: setVisibility, escalationRegion: setEscalationRegion, postAnonymously: setPostAnonymously,
    });
    restoreSavedPricing(payload.slots || [], payload.slotRateRows || []);
    setPendingManualWidening(null);
    setAuthoredManualWidening({});
    setPatternSchedule(null);
    setReviewedPatternScheduleKey('');
  };
  const restoreSavedDraft = (row: PrivatePostingDraft) => {
    if (row.pharmacy_id !== pharmacyId || editingShiftId || submittingRef.current || privateDraftWriteRef.current || (patterns && !patterns.canManage(row.pharmacy_id))
      || roleEditScopeRef.current !== roleEditScope || getApiConfig().baseURL !== noticeOrigin
      || getApiConfig().getSessionGeneration?.() !== noticeSessionGeneration || purchaseRecovery.controller?.getState().hasRecovery) return false;
    clearPrivateDateEdit();
    setPriorClockWindows([]);
    purchaseDraftRef.current = row;
    restorePostingInputs(row.payload, row.pharmacy_id);
    // Legacy drafts may omit widening entirely. Never retain a different
    // posting's dates or infer an automatic plan from offset-bearing times.
    const relative = privatePostingAutomaticWidening(row.payload.automaticWidening);
    const savedDates = relative ? {} : Object.fromEntries(Object.entries(row.payload.escalationDates ?? {}).map(([tier, stamp]) => [tier, stamp ?? '']));
    setEscalationDates(savedDates);
    setRequiresRelativeWideningReview(Boolean(relative));
    setEscalationPlan(relative ? { mode: 'auto', everyHours: relative.everyHours }
      : { mode: Object.values(savedDates).some(Boolean) ? 'custom' : 'off', everyHours: 24 });
    setActiveStep(0);
    return true;
  };
  const expiryOwner = patterns && postingSurface && !onCompleted && !isEmbedded && !isPrivateBooking
    && user?.id != null ? String(user.id) : '';
  const expiryWorkspace = JSON.stringify([postingSurface, activePersona, scopedPharmacyId]);
  const ordinaryOwner = postingSurface === 'owner' && user?.role === 'OWNER' && activePersona === 'staff'
    && !editingShiftId && !copy;
  const editContext = editBaseline?.scope === noticeReadScope ? editBaseline : null;
  const needsBaseline = Boolean(editingShiftId || copy);
  const currentBaseline = editingShiftId ? editContext?.hash : copy ? seedBaseline : undefined;
  const expiryOrigin = getApiConfig().baseURL;
  const expiryGeneration = getApiConfig().getSessionGeneration?.();
  const expiryDestination = typeof window === 'undefined' || !window.location ? '' : window.location.pathname + window.location.search + window.location.hash;
  const expiryScope = expiryOwner && expiryDestination ? JSON.stringify([expiryOwner, expiryOrigin, expiryGeneration, expiryDestination, expiryWorkspace, roleEditScope, user?.role]) : '';
  const expiryDraft = capturePrivatePostingDraft(postingDraft());
  // Derived quotes can refresh while the saved draft is being checked.
  const editedRateRows = slotRateRows.flatMap((row, index) => row.dirty ? [[index, row.rate]] : []);
  const expiryFingerprint = JSON.stringify([{ ...expiryDraft, slotRateRows: editedRateRows }, activeStep,
    escalationPlan, escalationDates, pendingManualWidening, authoredManualWidening, legalEditNoticePatch(),
    slotDate, slotStartTime, slotEndTime, isRecurring, recurringDays, recurringEndDate,
    selectedDates, selectedDateTimes, calendarView, purchaseDraftRef.current?.id, purchaseDraftRef.current?.revision, privateDraftWriteRef.current]);
  const expiryInputs = useRef({ fingerprint: expiryFingerprint, revision: 0 });
  if (expiryInputs.current.fingerprint !== expiryFingerprint) {
    expiryInputs.current = { fingerprint: expiryFingerprint, revision: expiryInputs.current.revision + 1 };
  }
  const activeExpiry = useRef({ scope: '', site: pharmacyId, recovery: false, manages: false, busy: false, baseline: currentBaseline });
  const authorityRecoveryPending = purchaseRecovery.view.hasRecovery || purchaseRecovery.view.hasPendingRequest
    || purchaseRecovery.locator.kind !== 'none';
  const managesCurrentExpirySite = Boolean(pharmacyId && patterns?.canManage(pharmacyId));
  activeExpiry.current = { scope: expiryScope, site: pharmacyId, recovery: authorityRecoveryPending, manages: managesCurrentExpirySite, busy: submitting || purchaseRecovery.view.busy, baseline: currentBaseline };
  const [expiryRestoreError, setExpiryRestoreError] = useState('');
  const checkingExpiry = useRef('');
  const [expiryConflict, setExpiryConflict] = useState(false);
  const [expiryRetry, setExpiryRetry] = useState(0);
  const expiryAttempt = useRef<{ identity: string; scope: string; revision: number; site: number } | null>(null);
  useEffect(() => {
    setExpiryRestoreError('');
    setExpiryConflict(false);
    checkingExpiry.current = '';
    if (!expiryScope || !pharmacies.length || (needsBaseline && !currentBaseline) || (copy && copyBlocked)) return;
    if (authorityRecoveryPending) {
      takeSessionExpiryForm(expiryOwner); // The exact retained purchase owns this route.
      return;
    }
    const identity = sessionExpiryFormIdentity(expiryOwner);
    if (!identity) return;
    const draft = takeSessionExpiryForm<InterruptedPosting>(expiryOwner, false, identity);
    if (!draft) return;
    const conflict = () => {
      setExpiryConflict(true);
      setExpiryRestoreError('Your newer form edits have been kept. Resume the saved inputs to replace them, or discard the saved inputs.');
    };
    const previous = expiryAttempt.current;
    if (previous?.identity === identity && previous.scope === expiryScope &&
      (previous.revision !== expiryInputs.current.revision || previous.site !== pharmacyId)) {
      conflict();
      return;
    }
    if (draft.version !== 1 || draft.apiOrigin !== expiryOrigin
      || (draft.workspace === undefined ? !ordinaryOwner : draft.workspace !== expiryWorkspace)
      || !Number.isSafeInteger(draft.pharmacyId)
      || !pharmacies.some(site => Number(site.id) === draft.pharmacyId) || !patterns?.canManage(draft.pharmacyId)
      || (draft.editNotices !== undefined && (!editingShiftId || !expiryRecord(draft.editNotices)
        || !Object.entries(draft.editNotices).every(([key, value]) => expiryNoticeKeys.has(key) && typeof value === 'boolean')))
      || !validInterruptedPosting(draft)) {
      takeSessionExpiryForm(expiryOwner);
      return;
    }
    if ((editingShiftId && draft.pharmacyId !== editContext?.site) || (copy && draft.pharmacyId !== copySite)) {
      takeSessionExpiryForm(expiryOwner);
      return;
    }
    if (needsBaseline && draft.baseline !== currentBaseline) {
      checkingExpiry.current = expiryScope;
      setExpiryRestoreError('The shift or draft source changed while you were signed out. Your saved inputs have not been applied.');
      return;
    }
    checkingExpiry.current = expiryScope;
    const { pharmacyId: site, payload, escalationPlan: plan, timetable, step } = draft;
    if (site !== pharmacyId) {
      // Never silently switch the pharmacy after recovery has started. The
      // explicit action authorizes only selection; the next run fences inputs.
      setExpiryConflict(true);
      setExpiryRestoreError('Saved inputs belong to another authorized pharmacy. Resume to select it, or discard the saved inputs.');
      return;
    }
    // The confirmed pharmacy change loads its rate defaults before an edit can conflict with recovery.
    if (!pricingDefaultsReady) return;
    const attempt = { identity, scope: expiryScope, revision: expiryInputs.current.revision, site };
    expiryAttempt.current = attempt;
    let current = true;
    const recoveryStore = editingShiftId || !postingSurface ? null : createBrowserPostingPurchaseRecoveryStore({
      environment: expiryOrigin, userId: expiryOwner, pharmacyId: site, surface: postingSurface, platform: 'web',
    });
    const isCurrent = () => current && activeExpiry.current.scope === expiryScope && activeExpiry.current.site === site
      && getApiConfig().getSessionGeneration?.() === expiryGeneration && getApiConfig().baseURL === expiryOrigin
      && expiryAttempt.current === attempt && activeExpiry.current.baseline === currentBaseline
      && sessionExpiryFormIdentity(expiryOwner) === identity && (!copy || copy.isCurrent());
    const unchanged = () => {
      if (!isCurrent()) return false;
      if (expiryInputs.current.revision !== attempt.revision || submittingRef.current || activeExpiry.current.busy
        || purchaseRecovery.controller?.getState().busy || freshWriteBlockedRef.current) {
        conflict(); return false;
      }
      return true;
    };
    const hasRetainedWrite = (record: Awaited<ReturnType<NonNullable<typeof recoveryStore>['load']>> | null) =>
      Boolean(record?.pending || record?.purchaseId || record?.draftWrite);
    void (recoveryStore?.load() ?? Promise.resolve(null)).then(async record => {
      if (!isCurrent()) return;
      if (!takeSessionExpiryForm<InterruptedPosting>(expiryOwner, false, identity)) {
        checkingExpiry.current = '';
        return;
      }
      if (activeExpiry.current.recovery || !activeExpiry.current.manages
        || hasRetainedWrite(record)) {
        takeSessionExpiryForm(expiryOwner);
        checkingExpiry.current = '';
        return;
      }
      let savedDraft: PrivatePostingDraft | null = null;
      if (draft.draftWrite && (copy || editingShiftId)) { setExpiryRestoreError('The saved draft request does not match this form.'); return; }
      if (draft.savedSeed) {
        if (!isPostingPurchaseId(draft.savedSeed.id) || !Number.isSafeInteger(draft.savedSeed.revision)
          || draft.savedSeed.revision < 1) {
          takeSessionExpiryForm(expiryOwner);
          checkingExpiry.current = '';
          return;
        }
      }
      try {
        savedDraft = await inspectPrivateDraftRecovery(site, draft.savedSeed, draft.draftWrite, privatePostingDrafts.get,
          (a, b) => postingPurchaseDraftSignature(a) === postingPurchaseDraftSignature(b));
      } catch (cause) {
        if (isCurrent()) setExpiryRestoreError(cause instanceof Error ? cause.message : 'The saved private draft could not be verified.');
        return;
      }
      const latest = await recoveryStore?.load();
      if (!isCurrent() || !activeExpiry.current.manages) return;
      if (activeExpiry.current.recovery || (latest && hasRetainedWrite(latest))) {
        takeSessionExpiryForm(expiryOwner, true, identity);
        checkingExpiry.current = '';
        return;
      }
      if (!unchanged()) return;
      if (copy && savedDraft) {
        setFreshCopyDraftId(savedDraft.id);
        setFreshSavedDraft(savedDraft);
      }
      purchaseDraftRef.current = savedDraft;
      privateDraftWriteRef.current = draft.draftWrite ?? null;
      notifyPrivateDraftWrite();
      if (!copy) setPriorClockWindows([]);
      restorePostingInputs(payload, site);
      if (editingShiftId && draft.editNotices && canUseEditNotices()) {
        setEditedNotices({ scope: noticeEditScope, choices: draft.editNotices });
      }
      setEscalationDates(plan.mode === 'custom'
        ? Object.fromEntries(Object.entries(payload.escalationDates ?? {}).map(([tier, stamp]) => [tier, stamp ?? ''])) : {});
      setRequiresRelativeWideningReview(plan.mode === 'auto');
      setEscalationPlan(plan);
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
      setPrivateDateEdit(timetable.dateEdit ?? null);
      const calendarFocus = timetable.selectedDates[0] || timetable.slotDate;
      if (calendarFocus) setCalendarDate(dayjs(calendarFocus).toDate());
      takeSessionExpiryForm(expiryOwner, true, identity);
      expiryAttempt.current = null;
      checkingExpiry.current = '';
    }).catch(() => {
      if (isCurrent()) setExpiryRestoreError('Your saved form is still here. Reload this page to retry recovery.');
    });
    return () => { current = false; };
    // Re-run only for authoritative owner/route/site changes, not ordinary form renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiryScope, expiryWorkspace, currentBaseline, copyBlocked, pharmacyId, pharmacies, authorityRecoveryPending, managesCurrentExpirySite, pricingDefaultsReady, expiryRetry]);

  useEffect(() => {
    if (!expiryScope || !pharmacyId || !managesCurrentExpirySite || !pharmacies.some(site => Number(site.id) === pharmacyId)
      || (needsBaseline && !currentBaseline) || copyBlocked || (editingShiftId && pharmacyId !== editContext?.site)
      || (copy && (pharmacyId !== copySite || !copy.isCurrent())) || purchaseRecovery.locator.kind !== 'none') return;
    return saveFormOnSessionExpiry(expiryOwner, (): InterruptedPosting | undefined => {
      const livePurchase = purchaseRecovery.controller?.getState() ?? purchaseRecovery.view;
      if (submitting || checkingExpiry.current === expiryScope
        || livePurchase.hasRecovery || livePurchase.hasPendingRequest || livePurchase.purchase
        || (copy && purchaseDraftRef.current && purchaseDraftRef.current.id !== freshCopyDraftId) || freshWriteBlockedRef.current || activeExpiry.current.scope !== expiryScope
        || activeExpiry.current.site !== pharmacyId || !activeExpiry.current.manages || getApiConfig().getSessionGeneration?.() !== expiryGeneration
        || getApiConfig().baseURL !== expiryOrigin) return;
      const inputs = postingDraft();
      const payload = capturePrivatePostingDraft(inputs);
      payload.dedicatedUserId = null;
      if (escalationPlan.mode !== 'custom') payload.escalationDates = {};
      const saved = purchaseDraftRef.current;
      return { version: 1, apiOrigin: expiryOrigin, workspace: expiryWorkspace, baseline: currentBaseline ?? undefined,
        savedSeed: saved ? { id: saved.id, revision: saved.revision } : undefined,
        draftWrite: !copy ? privateDraftWriteRef.current ?? undefined : undefined,
        editNotices: inputs.wideningNoticeEdits, pharmacyId, payload, step: activeStep, escalationPlan,
        timetable: { slotDate, slotStartTime, slotEndTime, isRecurring, recurringDays, recurringEndDate, selectedDates, selectedDateTimes, calendarView,
          dateEdit: privateDateEdit ?? undefined } };
    });
  });
  const buildPayload = () => buildShiftPostingPayload(postingDraft());

  // shortcut: the preview leaves out server-computed fields (distance, ratings); fine for a pre-post check.
  const previewShift = (): Shift => buildShiftPostingPreview(postingDraft(), selectedPharmacy) as Shift;

  // Read only the chosen pharmacy again; never reload the form or replace its edits.
  const proprietorScope = JSON.stringify([noticeReadScope, pharmacyId]);
  const activeProprietorScope = useRef(proprietorScope);
  activeProprietorScope.current = proprietorScope;
  const [proprietorRefresh, setProprietorRefresh] = useState<{ scope: string; busy?: boolean; note?: string }>({ scope: '' });
  const proprietorRequest = useRef<AbortController | null>(null);
  const proprietorReturn = useRef('');
  const draftTools = useRef<HTMLDivElement>(null);
  const refreshProprietor = useCallback(async () => {
    if (!pharmacyId || activeProprietorScope.current !== proprietorScope) return;
    proprietorRequest.current?.abort();
    const request = new AbortController();
    proprietorRequest.current = request;
    const current = () => !request.signal.aborted && activeProprietorScope.current === proprietorScope
      && getApiConfig().baseURL === noticeOrigin && getApiConfig().getSessionGeneration?.() === noticeSessionGeneration;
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
  }, [noticeOrigin, noticeSessionGeneration, pharmacyId, proprietorScope]);
  useEffect(() => {
    const onReturn = () => {
      if (proprietorReturn.current !== proprietorScope) return;
      proprietorReturn.current = '';
      void refreshProprietor();
    };
    window.addEventListener('focus', onReturn);
    return () => { window.removeEventListener('focus', onReturn); proprietorRequest.current?.abort(); };
  }, [proprietorScope, refreshProprietor]);
  const publicAudience = visibility === 'PLATFORM';
  const widensToPublic = visibility !== '' && !publicAudience && allowedVis.includes('PLATFORM')
    && (escalationPlan.mode === 'auto' || (escalationPlan.mode === 'custom' && Boolean(escalationDates.platform)));
  const proprietorMessage = !isPrivateBooking && selectedPharmacy && (publicAudience || widensToPublic)
    ? pharmacistAdvertisingMessage(selectedPharmacy, roleNeeded, 'PLATFORM') : null;
  const listedProprietor = selectedPharmacy as (PharmacyOption & { publicPharmacistAdvertising?: { ready: boolean } }) | undefined;
  const knownProprietorBlock = Boolean(!editingShiftId && publicAudience && proprietorMessage
    && listedProprietor?.publicPharmacistAdvertising?.ready === false);
  const refreshStatus = proprietorRefresh.scope === proprietorScope ? proprietorRefresh : null;
  const proprietorHref = pharmacyId ? pharmacyDetailsHref?.(pharmacyId) : undefined;
  const proprietorNotice = proprietorMessage ? <Alert severity="warning">
    <Typography component="h3" variant="subtitle2">{publicAudience
      ? 'Verify this pharmacy’s proprietor to post publicly' : 'Verify this pharmacy’s proprietor before widening to Public'}</Typography>
    <Typography variant="body2">{proprietorMessage}</Typography>
    <Stack direction="row" flexWrap="wrap" useFlexGap gap={1} mt={1}>
      {proprietorHref && <Button href={proprietorHref} target="_blank" rel="noopener noreferrer"
        onClick={() => { proprietorReturn.current = proprietorScope; }} color="inherit"
        aria-label="Open pharmacy details (opens in a new tab)">Open pharmacy details</Button>}
      <Button color="inherit" disabled={refreshStatus?.busy} onClick={() => void refreshProprietor()}>Check verification status</Button>
      {!editingShiftId && <Button color="inherit" onClick={() => {
        draftTools.current?.focus({ preventScroll: true });
        draftTools.current?.scrollIntoView({ block: 'start' });
      }}>Go to private draft tools</Button>}
    </Stack>
    <Typography variant="body2">{publicAudience ? 'Keep working here or save a private draft.'
      : 'You can start with your selected audience; the shift can’t reach Public until verification is complete.'} If you can’t edit this pharmacy, ask its owner or admin to verify.</Typography>
    {refreshStatus?.note && <Typography role="status" variant="body2">{refreshStatus.note}</Typography>}
  </Alert> : refreshStatus?.note && roleNeeded === 'PHARMACIST' && (publicAudience || widensToPublic) && !isPrivateBooking
    ? <Alert severity="success" role="status">{refreshStatus.note}</Alert> : null;

  const reviewPurchase = async () => {
    if (knownProprietorBlock) { showSnackbar('Verify this pharmacy’s proprietor before reviewing the purchase.', 'error'); return; }
    // An open date edit has taken that date out of the list; never review or post without it.
    if (privateDateEdit) { showSnackbar('Add the edited date or keep the original before reviewing this posting.', 'error'); return; }
    if (privateDraftWriteRef.current) { showSnackbar('Retry the earlier private draft save before reviewing this posting.', 'error'); return; }
    if (copy && (!copy.isCurrent() || freshWriteBlockedRef.current)) return;
    const validation=validateShiftPostingDraft(postingDraft());
    if(validation){showSnackbar(validation,'error');return;}
    if(!ensureManualEscalation() || !ensurePatternReview())return;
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
    if (privateDateEdit) { showSnackbar('Add the edited date or keep the original before posting.', 'error'); return; }
    if (privateDraftWriteRef.current) { showSnackbar('Retry the earlier private draft save before posting.', 'error'); return; }
    if(copyBlocked||(copy&&(!copy.isCurrent()||freshWriteBlockedRef.current))||submitting||purchaseRecovery.view.busy)return;
    if(!editingShiftId&&(purchaseRecovery.view.hasRecovery||purchaseRecovery.locator.kind!=='none')) {
      await purchaseRecovery.controller?.refresh();return;
    }
    if (knownProprietorBlock) return;
    const validation = validateShiftPostingDraft(postingDraft());
    if (validation) return showSnackbar(validation, 'error');
    if (!ensureManualEscalation() || !ensurePatternReview()) return;

    submittingRef.current = true;
    setSubmitting(true);
    const payload = buildPayload();

    try {
      if (copy && !isNewFtpt && postingSurface && user?.id != null) {
        const record = await createBrowserPostingPurchaseRecoveryStore({
          environment: getApiConfig().baseURL, userId: user.id, pharmacyId: copy.pharmacyId, surface: postingSurface, platform: 'web',
        }).load();
        if (!copy.isCurrent() || !ensureManualEscalation()) return;
        if (patternAuto && !ensurePatternReview()) return;
        if (record.pending || record.purchaseId || record.draftWrite) {
          showSnackbar('Review the earlier posting before submitting this new copy.', 'error');
          await purchaseRecovery.controller?.refresh();
          return;
        }
      }
      if(isNewFtpt) {
        const controller=purchaseRecovery.controller;
        if(!controller){showSnackbar('Choose an authorized pharmacy workspace before continuing.','error');return;}
        const legacy=await controller.allowLegacy(buildPostingPurchasePayload(postingDraft()));
        if (!ensureManualEscalation()) return;
        if (patternAuto && !ensurePatternReview()) return;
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
      const refusal = publicAudience && !isPrivateBooking && refusedPublicPharmacistAdvertising(err);
      if (refusal) {
        if (activeProprietorScope.current === proprietorScope && getApiConfig().baseURL === noticeOrigin
          && getApiConfig().getSessionGeneration?.() === noticeSessionGeneration) {
          proprietorRequest.current?.abort();
          setPharmacies(items => items.map(item => item.id === pharmacyId
            ? { ...item, publicPharmacistAdvertising: refusal } : item));
          setProprietorRefresh({ scope: proprietorScope });
        }
        return;
      }
      console.error('Post shift failed', err);
      showSnackbar(formatPostShiftError(err), 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };
  useEffect(() => {
    if (activeStep > steps.length - 1) {
      setActiveStep(steps.length - 1);
    }
  }, [steps.length, activeStep]);

  const selectPharmacy = (selection: SetStateAction<number | ''>) => {
    const next = typeof selection === 'function' ? selection(pharmacyId) : selection;
    if (next === pharmacyId) return;
    if (!editingShiftId && pharmacyId !== '') {
      draftNoticeGeneration.current += 1;
      if (notifyPharmacyStaff || notifyFavoriteStaff || notifyChainMembers) setDraftNoticesReset(true);
      setNotifyPharmacyStaff(false);
      setNotifyFavoriteStaff(false);
      setNotifyChainMembers(false);
    }
    setPharmacyId(next);
  };
  const noticeGeneration = draftNoticeGeneration.current;
  const setDraftNotice = (setNotice: (selection: SetStateAction<boolean>) => void) => (selection: SetStateAction<boolean>) => {
    if (noticeGeneration === draftNoticeGeneration.current) setNotice(selection);
  };

  const dateEditorHeading = useRef<HTMLHeadingElement>(null);
  const focusDateEditor = () => {
    dateEditorHeading.current?.focus({ preventScroll: true });
    dateEditorHeading.current?.scrollIntoView({ block: 'start' });
  };

  const focusEditingDateAfterStepChange = useRef(false);
  const reviewPrivateDateEdit = () => {
    const dateStep = steps.findIndex(step => step.key === 'timetable');
    if (dateStep < 0) return;
    if (dateStep === activeStep) focusDateEditor();
    else {
      focusEditingDateAfterStepChange.current = true;
      setActiveStep(dateStep);
    }
  };
  useEffect(() => {
    if (!focusEditingDateAfterStepChange.current) return;
    focusEditingDateAfterStepChange.current = false;
    focusDateEditor();
  }, [activeStep]);

  const renderStepContent = (step: number) => {
    const stepKey = steps[step]?.key;
    switch (stepKey) {
      case 'details':
        return (
          <PostShiftDetailsStep
            isDarkMode={isDarkMode}
            isEmbedded={isEmbedded}
            pharmacies={pharmacies}
            pharmaciesLoading={pharmaciesLoading}
            pharmacyId={pharmacyId}
            setPharmacyId={selectPharmacy}
            scopedPharmacyId={lockedPharmacyId}
            roleNeeded={roleNeeded}
            setRoleNeeded={setRoleNeeded}
            roleLocked={roleLocked}
            employmentType={employmentType}
            showCasualChoice={copyCasual}
            setEmploymentType={setEmploymentType}
            descriptionTemplateLoading={descriptionTemplateLoading}
            descriptionTemplate={descriptionTemplate}
            descriptionTemplateSaving={descriptionTemplateSaving}
            descriptionTemplateError={descriptionTemplateError}
            descriptionTemplateDeleting={descriptionTemplateDeleting}
            retryDescriptionTemplate={retryDescriptionTemplate}
            handleDeleteDescriptionTemplate={handleDeleteDescriptionTemplate}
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
            setVisibility={next => { if (patternSeed) setPatternNeedsAudience(false); setVisibility(next); }}
            allowedVis={allowedVis}
            regionalChoices={regionalChoices} escalationRegion={escalationRegion} setEscalationRegion={setEscalationRegion}
            proprietorNotice={proprietorNotice}
            canPostAnonymously={canPostAnonymously}
            postAnonymously={postAnonymously}
            setPostAnonymously={setPostAnonymously}
            showNotifyPharmacyStaff={showNotifyPharmacyStaff}
            showNotifyFavoriteStaff={showNotifyFavoriteStaff}
            showNotifyChainMembers={showNotifyChainMembers}
            notifyPharmacyStaff={editingShiftId ? resolveEditNotice('notifyPharmacyStaff') : notifyPharmacyStaff}
            setNotifyPharmacyStaff={editingShiftId ? setEditNotice('notifyPharmacyStaff') : setDraftNotice(setNotifyPharmacyStaff)}
            notifyFavoriteStaff={editingShiftId ? resolveEditNotice('notifyFavoriteStaff') : notifyFavoriteStaff}
            setNotifyFavoriteStaff={editingShiftId ? setEditNotice('notifyFavoriteStaff') : setDraftNotice(setNotifyFavoriteStaff)}
            notifyChainMembers={editingShiftId ? resolveEditNotice('notifyChainMembers') : notifyChainMembers}
            setNotifyChainMembers={editingShiftId ? setEditNotice('notifyChainMembers') : setDraftNotice(setNotifyChainMembers)}
            editingWideningNotices={canEditWideningNotices}
            draftNoticesReset={!editingShiftId && draftNoticesReset && !isPrivateBooking}
            noticeResetOnPharmacyMove={Boolean(originalEditNotices && postingSurface && !isEmbedded && !isPrivateBooking
              && selectedPharmacy && pharmacyId !== originalEditNotices.pharmacyId && patterns?.canManage(Number(pharmacyId)))}
            escalationDates={effectiveEscalationDates}
            wideningTimezone={wideningTimezone}
            manualWallEdits={escalationPlan.mode === 'custom' ? manualWallEdits : {}}
            onEditManualTime={editManualWideningTime}
            onDiscardManualEdits={() => setPendingManualWidening(null)}
            manualEscalationProblem={manualEscalationProblem}
            manualEscalationOutOfOrder={manualEscalationOutOfOrder}
            automaticReviewPending={patternAuto && !patternScheduleCurrent}
            setEscalationDates={setEscalationDates}
          />
        );
      case 'timetable':
        return (
          <>
          {priorClockWindows.length > 0 && <Alert severity="info" sx={{ mb: 2 }}>
            Previous clock windows: {priorClockWindows.map(w => `${w.startTime}–${w.endTime}`).join(', ')}. No dates or times were scheduled. Choose new dates and review their actual times.
          </Alert>}
          <PostShiftTimetableStep
            dateEditorHeading={dateEditorHeading}
            editedOriginal={privateDateEdit?.original}
            onKeepOriginalDate={() => { keepOriginalDate(); focusDateEditor(); }}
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
            calendarNow={calendarNow}
            error={timetableError}
            showError={setTimetableError}
          />
          </>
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
            escalationDates={effectiveEscalationDates}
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

          {expiryRestoreError && <Alert severity="warning" sx={{ mb: 2 }} action={
            <Stack direction="row" spacing={1}>
              {expiryConflict && <Button color="inherit" onClick={() => {
                if (activeExpiry.current.scope !== expiryScope || submittingRef.current ||
                  !window.confirm('Replace your newer edits with the saved inputs?')) return;
                const draft = takeSessionExpiryForm<InterruptedPosting>(expiryOwner, false);
                if (!draft || !patterns?.canManage(draft.pharmacyId)) return;
                expiryAttempt.current = null;
                if (draft.pharmacyId !== pharmacyId) setPharmacyId(draft.pharmacyId);
                setExpiryRetry(value => value + 1);
              }}>Resume saved inputs</Button>}
              <Button color="inherit" onClick={() => {
                if (activeExpiry.current.scope !== expiryScope) return;
                takeSessionExpiryForm(expiryOwner);
                expiryAttempt.current = null;
                checkingExpiry.current = '';
                setExpiryConflict(false);
                setExpiryRestoreError('');
              }}>Discard saved inputs</Button>
            </Stack>
          }>{expiryRestoreError}</Alert>}
          {copy && copyBlocked && <Stack spacing={1} sx={{ mb: 2 }}>
            <Alert severity={copyError ? 'warning' : 'info'} role={copyError ? 'alert' : 'status'}>
              {copyError || (patternSeed ? 'Opening this shift pattern…' : 'Checking whether this completed shift can be copied…')}
            </Alert>
            {copyError && <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Button onClick={() => { setCopyError(''); setCanStartBlank(false); setReviewEarlierPosting(false); setCopyState('waiting'); }}>Retry check</Button>
              {reviewEarlierPosting && <Button onClick={copy.startBlank}>Review earlier posting</Button>}
              {canStartBlank && <Button onClick={copy.startBlank}>Start a blank shift</Button>}
            </Stack>}
          </Stack>}
          {copy && copyState === 'applied' && (patternSeed || priorClockWindows.length > 0) && <Alert severity="info" sx={{ mb: 2 }}>
            {`${patternSeed ? 'Shift pattern opened' : 'Job details copied'} in ${freshSavedDraft ? 'a private draft' : 'an unsaved private draft'}.`}
            {' Add new dates and review pay, who sees the shift and when, and any fees before posting.'}
          </Alert>}
          {patternSeed && copyState === 'applied' && patternSettingNotice && <Alert severity="warning" sx={{ mb: 2 }}>{patternSettingNotice}</Alert>}
          {patternSeed && copyState === 'applied' && patternReviewProblem && <Alert severity="warning" sx={{ mb: 2 }}>{patternReviewProblem}</Alert>}
          <Stack ref={draftTools} tabIndex={-1} role="group" aria-label="Draft and shift pattern tools" direction="row" gap={0.5} flexWrap="wrap" alignItems="center"
            sx={{
              mb: 2, pb: 1.25, borderBottom: '1px solid var(--ct-border-color)',
              '&:empty': { display: 'none' }, '& .MuiAlert-root': { flex: '1 0 100%' },
              '& .MuiButton-root': { minHeight: 44, px: { xs: 1.1, sm: 1.5 } },
              '& .MuiButton-root:not(.Mui-disabled)': { color: 'var(--ct-accent-strong)' },
            }}>
            {!copyBlocked && !editingShiftId && pharmacyId && <PrivatePostingDrafts
              key={JSON.stringify([user.id, activePersona, pharmacyId, freshCopyDraftId, getApiConfig().baseURL, getApiConfig().getSessionGeneration?.()])}
              pharmacyId={Number(pharmacyId)} draft={postingDraft} onRestore={restoreSavedDraft} selectedDraftRef={!copy ? purchaseDraftRef : undefined}
              pendingWriteRef={!copy ? privateDraftWriteRef : undefined} onPendingWriteChange={notifyPrivateDraftWrite}
              freshDraftId={freshCopyDraftId}
              dateEditRecovery={privateDateEdit ? {
                onReview: isLocumLike ? reviewPrivateDateEdit : keepOriginalDate,
                actionLabel: isLocumLike ? 'Go to date editor' : 'Keep original date',
              } : undefined}
              automaticWideningHours={!isPrivateBooking && escalationPlan.mode === 'auto' ? escalationPlan.everyHours : undefined}
              latestFreshDraft={freshSavedDraft}
              onFreshDraftSaved={trackFreshDraft}
              onFreshWriteBlocked={trackFreshWrite}
              canSaveFresh={copy ? () => copy.isCurrent() && !purchaseRecovery.controller?.getState().busy : undefined}
              disabled={hasUncommittedManualTime||(!wideningZoneAvailable&&manuallyScheduled.length>0)||submitting||purchaseRecovery.view.busy||purchaseRecovery.view.hasRecovery
                ||(copySite!==null&&(purchaseRecovery.view.hasPendingRequest||Boolean(purchaseRecovery.view.error)))} />}
            {patterns && !copyBlocked && !editingShiftId && pharmacyId && selectedPharmacy && patterns.canManage(Number(pharmacyId)) && (
              <PostingPatterns
                key={JSON.stringify([user.id, activePersona, scopedPharmacyId, pharmacyId, getApiConfig().getSessionGeneration?.()])}
                pharmacyId={Number(pharmacyId)} pharmacyName={selectedPharmacy.name}
                canSave={steps[activeStep]?.key === 'review' && Boolean(roleNeeded && employmentType) && !isPrivateBooking}
                automaticEscalation={escalationPlan.mode === 'auto' ? { everyHours: escalationPlan.everyHours } : null}
                blocked={submitting || Boolean(privateDraftWriteRef.current) || freshWriteBlocked || purchaseRecovery.view.busy || purchaseRecovery.view.hasRecovery
                  || purchaseRecovery.view.hasPendingRequest || Boolean(purchaseRecovery.view.purchase) || purchaseRecovery.locator.kind !== 'none'}
                isCurrent={() => patterns.canManage(Number(pharmacyId)) && (!copy || copy.isCurrent())}
                hrefFor={id => patterns.hrefFor(Number(pharmacyId), id)} getDraft={postingDraft}
              />
            )}
          </Stack>
          {purchaseRecovery.visible&&<PostingPurchasePanel controller={purchaseRecovery.controller} view={purchaseRecovery.view}
            formSignature={formSignature} onReview={reviewPurchase} onAnother={startNewPurchasePosting} onOpenEarlier={copy ? () => {
              if (copy.isCurrent() && window.confirm('Leave this new draft to review the earlier posting? Unsaved edits will not be kept.')) copy.startBlank();
            } : undefined} vacancyCount={vacancyCount} onVacancyCountChange={setVacancyCount} disabled={submitting||Boolean(privateDraftWriteRef.current)||freshWriteBlocked}/>}
          {!copyBlocked && <PostShiftWizardShell
            steps={steps}
            activeStep={activeStep}
            setActiveStep={setActiveStep}
            isMobile={isMobile}
            isEmbedded={isEmbedded}
            isEditing={Boolean(editingShiftId)}
            slotsLength={slots.length}
            dateEditOpen={Boolean(privateDateEdit)}
            onEditDates={focusDateEditor}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitDisabled={knownProprietorBlock||Boolean(privateDraftWriteRef.current)||Boolean(privateDateEdit)||freshWriteBlocked||Boolean(manualEscalationProblem)||Boolean(patternReviewProblem)||(patternAuto&&!patternScheduleReviewed)||purchaseRecovery.view.busy||(!editingShiftId&&purchaseRecovery.view.hasRecovery)}
            submitLabel={isNewFtpt&&purchaseRecovery.view.capability!=='disabled'?'Review purchase':undefined}
          >
            {patternScheduleCurrent && patternSchedule && onPatternReview && (patternReviewTimesVisible ? <Alert severity="info" sx={{ mb: 2 }}>
              <Typography component="h3" variant="subtitle2">Automatic widening</Typography>
              <Typography>Starts with {postingAudienceLabel(visibility)} when you post. The times below use a {escalationPlan.everyHours}-hour interval calculated when you opened this review. Times are shown in the pharmacy’s local time:</Typography>
              <ul>
                {patternReviewRows.map(({ tier, time }) => (
                  <li key={tier}>{postingAudienceLabel(tier)}{tier === 'REGION' && escalationRegion ? ` (${escalationRegion})` : ''}
                    {': '}{time}</li>
                ))}
              </ul>
              <FormControlLabel control={<Checkbox
                checked={patternScheduleReviewed}
                onChange={(_, checked) => setReviewedPatternScheduleKey(checked ? patternApprovalKey : '')}
              />} label="I reviewed these automatic widening audiences and times." />
            </Alert> : <Alert severity="warning" sx={{ mb: 2 }}>
              We can’t show this pharmacy’s local widening times. Check the pharmacy’s time zone before continuing.
            </Alert>)}
            {steps[activeStep]?.key === 'review' && proprietorNotice}
            {renderStepContent(activeStep)}
            {activeStep === steps.length - 1 && (!isNewFtpt||purchaseRecovery.view.capability==='disabled') && <PostShiftFeePreview pharmacyId={pharmacyId}
              employmentType={employmentType} dates={expandedSlots.map(slot => slot.date)} editingShiftId={editingShiftId}
              scopeKey={`${user?.id ?? 'anonymous'}:${activePersona ?? ''}:${scopedPharmacyId ?? ''}`} />}
          </PostShiftWizardShell>}
        </Paper>
        <Snackbar open={snackbar.open} autoHideDuration={4000} onClose={() => setSnackbar(s => ({ ...s, open: false }))}>
          <Alert onClose={() => setSnackbar(s => ({ ...s, open: false }))} severity={snackbar.severity} sx={{ width: '100%' }}>{snackbar.message}</Alert>
        </Snackbar>
      </Container>
  );
};

export default PostShiftForm;
