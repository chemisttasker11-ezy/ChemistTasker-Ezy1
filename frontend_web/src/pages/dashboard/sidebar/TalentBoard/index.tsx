import { talentFeedParams } from '@chemisttasker/shared-core';
import { normalizeVerification, projectPublicTalentCandidate, resolveTalentBookingRole } from '@chemisttasker/shared-core';
import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
﻿import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Alert, Box, Button, Chip, Divider, Drawer, IconButton, Paper, Stack, Pagination, Typography, Dialog } from "@mui/material";
import { Megaphone, SlidersHorizontal } from "lucide-react";
import PageHeader from "../../../../components/ui/PageHeader";
import { BadgeGuideLink } from "@chemisttasker/shared-ui/VerificationBadges";
import {
  Close as CloseIcon,
} from "@mui/icons-material";
import { useTalentFeed } from "./hooks/useTalentFeed";
import { useTalentFilters } from "./hooks/useTalentFilters";
import PitchDialog, { type PitchCalendarRead, type PitchFormState, type PitchReadState } from "./components/PitchDialog";
import AvailabilitySidebar from "./components/AvailabilitySidebar";
import { TalentOfferDialog } from './components/TalentOfferDialog';
import TalentCardV2 from "./components/TalentCardV2";
import DashboardContentState from "../../../../components/dashboard/DashboardContentState";
import FiltersSidebar, { TalentFilterState } from "./components/FiltersSidebar";
const PostShiftPage = lazy(() => import("../PostShiftPage"));
import { Candidate } from "./types";
import { mapAvailabilityToPitchSlots, allWorkTypes, resolveTalentSkillLabel, todayIso } from "./talentModel";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  canPublishTalent,
  createBrowserPendingPitchStore,
  sendPendingPitch,
  getApiConfig,
  type PendingPitch,
  deleteExplorerPost,
  fetchUserAvailabilityService,
  getOnboarding,
  getExplorerPostForEditing,
  getRatingsSummary,
  likeExplorerPost,
  unlikeExplorerPost,
  updateOnboardingForm,
  updateExplorerPost,
  renewExplorerPost,
  confirmExplorerAvailability,
} from "@chemisttasker/shared-core";
import { otherStaffRoleLabel } from "../../../../utils/roleLabels";

type TalentBoardProps = {
  publicMode?: boolean;
  externalPosts?: Record<string, any>[];
  externalLoading?: boolean;
  externalError?: string | null;
  onRequireLogin?: (reason?: "like" | "calendar" | "booking") => void;
};

const mapSavedPitchSlot = (entry: any) => {
  if (typeof entry === 'string') {
    return { date: entry, startTime: '09:00', endTime: '17:00', isAllDay: false, notes: '' };
              }
              return {
                date: String(entry?.date || ''),
                startTime: entry?.start_time || entry?.startTime || '09:00',
                endTime: entry?.end_time || entry?.endTime || '17:00',
                isAllDay: Boolean(entry?.is_all_day ?? entry?.isAllDay),
                notes: entry?.notes || '',
              };
            };

const isPitchReadDenied = (error: unknown) =>
  typeof error === "object" && error !== null && "status" in error &&
  (error.status === 401 || error.status === 403);

const TalentBoard: React.FC<TalentBoardProps> = ({
  publicMode = false,
  externalPosts,
  externalLoading,
  externalError,
  onRequireLogin,
}) => {
  const { user, isAdminUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [filters, setFilters] = useState<TalentFilterState>({
    search: "",
    roles: [] as string[],
    workTypes: [] as string[],
    states: [] as string[],
    skills: [] as string[],
    willingToTravel: false,
    placementSeeker: false,
    availabilityStart: null,
    availabilityEnd: null,
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [selectedCalendarCandidate, setSelectedCalendarCandidate] = useState<Candidate | null>(null);
  const [talentOffer, setTalentOffer] = useState<{candidate: Candidate; dates: string[]} | null>(null);
  const [isPostShiftModalOpen, setIsPostShiftModalOpen] = useState(false);
  const [previousSearch, setPreviousSearch] = useState(location.search);
  const [expandedRoleSkills, setExpandedRoleSkills] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [saveError, setSaveError] = useState<string | null>(null);
  const serverFeed = externalPosts == null;
  const referenceCode = new URLSearchParams(location.search).get('reference_code');
  const feed = useTalentFeed({ enabled: serverFeed, publicMode, scopeKey: String(user?.id ?? 'public'),
    params: talentFeedParams(filters, page, pageSize, referenceCode) });
  const posts = externalPosts ?? feed.posts;
  const loading = externalLoading ?? feed.loading;
  const error = externalError ?? saveError ?? feed.error;
  const reload = feed.reload;

  const [ratingSummary, setRatingSummary] = useState<Record<number, { average: number; count: number }>>({});
  const ratingFetchRef = useRef<Set<number>>(new Set());


  const candidates = useMemo<Candidate[]>(() => posts.map(post => {
    // Shared with Expo and migrated Next: one public-domain projection for role,
    // work type, skill registry, future dates, badges and anonymous identities.
    const candidate = projectPublicTalentCandidate(post, skillsRegistry as any);
    const rating = candidate.authorUserId != null ? ratingSummary[candidate.authorUserId] : undefined;
    return {
      ...candidate,
      ratingAverage: rating?.average ?? candidate.ratingAverage ?? 0,
      ratingCount: rating?.count ?? candidate.ratingCount ?? 0,
      verification: normalizeVerification((post as any).verification, (post as any).ahpra),
    };
  }), [posts, ratingSummary]);

  const localFilters = useTalentFilters(candidates, filters);
  const processedCandidates = serverFeed ? candidates : localFilters.filtered;
  const roleOptions = serverFeed ? feed.facets.roles : localFilters.roleOptions;
  const stateOptions = serverFeed ? feed.facets.states : localFilters.stateOptions;
  const roleSkillOptions = serverFeed ? feed.facets.role_skills : localFilters.roleSkillOptions;
  const softwareOptions = serverFeed ? feed.facets.software : localFilters.softwareOptions;
  const resultCount = serverFeed ? feed.totalCount : processedCandidates.length;






  const pageCount = Math.max(1, Math.ceil(resultCount / pageSize));

  useEffect(() => {
    setPage(1);
  }, [
    filters.search,
    filters.roles,
    filters.workTypes,
    filters.states,
    filters.skills,
    filters.willingToTravel,
    filters.placementSeeker,
    filters.availabilityStart,
    filters.availabilityEnd, filters.savedOnly, filters.minHourlyRate, filters.maxHourlyRate,
    filters.maxDistanceKm, filters.originLatitude, filters.originLongitude,
  ]);

  const keepPageForRetry = serverFeed && (publicMode ? feed.retrySamePage : Boolean(feed.error));
  useEffect(() => {
    // A retryable unavailable page is not a successful empty result. Keep its
    // exact page and filters available for the user's retry, without old cards.
    if (!loading && !keepPageForRetry && page > pageCount) {
      setPage(pageCount);
    }
  }, [page, pageCount, loading, keepPageForRetry]);

  const pagedCandidates = useMemo(() => {
    const start = (page - 1) * pageSize;
    return serverFeed ? processedCandidates : processedCandidates.slice(start, start + pageSize);
  }, [processedCandidates, page, serverFeed]);

  // Ratings for the people on the visible page only (one request each, applied together). Fetching every
  // profile's rating up front sent hundreds of requests and re-rendered the board for each answer.
  useEffect(() => {
    if (!user) return;
    const ids = Array.from(new Set(pagedCandidates.map((candidate) => candidate.authorUserId)))
      .filter((id): id is number => typeof id === "number" && !ratingFetchRef.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => ratingFetchRef.current.add(id));
    Promise.allSettled(ids.map((id) => getRatingsSummary({ target_type: "worker", target_id: id }))).then((results) => {
      const next: Record<number, { average: number; count: number }> = {};
      results.forEach((result, index) => {
        if (result.status !== "fulfilled") {
          ratingFetchRef.current.delete(ids[index]); // retry next time the person is shown
          return; // leave unset so any rating data already in the post payload is used
        }
        const res: any = result.value;
        const average = Number(res?.average ?? 0);
        const count = Number(res?.count ?? 0);
        next[ids[index]] = { average: Number.isFinite(average) ? average : 0, count: Number.isFinite(count) ? count : 0 };
      });
      if (Object.keys(next).length) setRatingSummary((prev) => ({ ...prev, ...next }));
    });
  }, [pagedCandidates, user?.id]);

  const activeFilterCount =
    filters.roles.length +
    filters.workTypes.length +
    filters.states.length +
    filters.skills.length +
    (filters.availabilityStart ? 1 : 0) +
    (filters.availabilityEnd ? 1 : 0) +
    (filters.search ? 1 : 0) +
    (filters.willingToTravel ? 1 : 0) +
    (filters.placementSeeker ? 1 : 0) + (filters.savedOnly ? 1 : 0) +
    (filters.minHourlyRate || filters.maxHourlyRate ? 1 : 0) + (filters.maxDistanceKm && filters.originLatitude != null ? 1 : 0);

  const toggleFilter = (category: keyof typeof filters, value: string) => {
    setFilters((prev) => {
      const current = prev[category] as string[];
      if (current.includes(value)) {
        return { ...prev, [category]: current.filter((item) => item !== value) } as typeof prev;
      }
      return { ...prev, [category]: [...current, value] } as typeof prev;
    });
  };

  const toggleBooleanFilter = (key: "willingToTravel" | "placementSeeker") => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleRoleSkillExpand = (role: string) => {
    setExpandedRoleSkills((prev) => ({ ...prev, [role]: !prev[role] }));
  };


  const canRequestBooking = useMemo(() => {
    if (!user) return false;
    const roleKey = (user.role || "").toUpperCase();
    if (
      [
        "OWNER",
        "PHARMACY_ADMIN",
        "PHARMACY_OWNER",
        "ORG_ADMIN",
        "ORG_OWNER",
        "ORG_STAFF",
        "CHIEF_ADMIN",
        "REGION_ADMIN",
        "ORGANIZATION",
      ].includes(roleKey)
    ) {
      return true;
    }
    return Boolean(isAdminUser);
  }, [user, isAdminUser]);

  const handleViewCalendar = useCallback(
    (candidate: Candidate) => {
      if (publicMode) {
        onRequireLogin?.("calendar");
        return;
      }
      setSelectedCalendarCandidate(candidate);
    },
    [publicMode, onRequireLogin]
  );

  const handleRequestBooking = useCallback((candidate: Candidate, dates: string[], newDirect = false) => {
    if (!canRequestBooking) return;
    if (candidate.referenceCode && !newDirect) {
      setSelectedCalendarCandidate(null);
      setTalentOffer({ candidate, dates });
      return;
    }
    const targetUserId = candidate.authorUserId ?? candidate.explorerUserId ?? null;
    if (!targetUserId) return;
    const uniqueDates = Array.from(new Set(dates)).sort();
    const params = new URLSearchParams(location.search);
    if (uniqueDates.length > 0) {
      params.set("dates", uniqueDates.join(","));
      const firstSlot = (candidate.availableSlots || []).find((slot) => uniqueDates.includes(slot.date));
      const startTime = firstSlot?.startTime || (firstSlot as any)?.start_time || null;
      const endTime = firstSlot?.endTime || (firstSlot as any)?.end_time || null;
      if (startTime) params.set("start_time", String(startTime).slice(0, 5));
      if (endTime) params.set("end_time", String(endTime).slice(0, 5));
    }
    params.set("dedicated_user", String(targetUserId));
    const shiftRole = resolveTalentBookingRole(candidate.rawRoleCategory, candidate.explorerRoleType, candidate.role);
    if (shiftRole) {
      params.set("role", shiftRole);
      params.set("role_needed", shiftRole);
    }
    params.set("embedded", "1");
    setPreviousSearch(location.search);
    navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true });
    setSelectedCalendarCandidate(null);
    setIsPostShiftModalOpen(true);
  }, [canRequestBooking, location.pathname, location.search, navigate]);

  const handleBookTalent = useCallback((candidate: Candidate) => {
    handleRequestBooking(candidate, candidate.isFullTimeApplication ? [] : candidate.availableDates || []);
  }, [handleRequestBooking]);

  const handleClosePostShiftModal = useCallback(() => {
    setIsPostShiftModalOpen(false);
    navigate({ pathname: location.pathname, search: previousSearch }, { replace: true });
  }, [location.pathname, navigate, previousSearch]);

  const handlePostShiftCompleted = useCallback(() => {
    handleClosePostShiftModal();
  }, [handleClosePostShiftModal]);

  const pendingSaves = useRef(new Set<string>());
  const saveScope = String(user?.id ?? 'public');
  const saveScopeRef = useRef(saveScope);
  saveScopeRef.current = saveScope;
  useEffect(() => () => { saveScopeRef.current = 'unmounted'; }, []);
  const handleToggleLike = useCallback(async (candidate: Candidate) => {
    if (publicMode) { onRequireLogin?.('like'); return; }
    const key = saveScope + ':' + candidate.id;
    if (pendingSaves.current.has(key) || saveScopeRef.current !== saveScope) return;
    pendingSaves.current.add(key);
    setSaveError(null);
    try {
      if (candidate.isLikedByMe) await unlikeExplorerPost(candidate.id);
      else await likeExplorerPost(candidate.id);
      if (saveScopeRef.current === saveScope) await reload();
    } catch (error: any) {
      if (saveScopeRef.current === saveScope) setSaveError(error?.message || 'The saved card could not be updated. Please retry.');
    } finally { pendingSaves.current.delete(key); }
  }, [onRequireLogin, publicMode, reload, saveScope]);

  const clearAllFilters = () => {
    setFilters({
      search: "",
      roles: [],
      workTypes: [],
      states: [],
      skills: [],
      willingToTravel: false,
      placementSeeker: false,
      availabilityStart: null,
      availabilityEnd: null,
    });
  };

  const [pitchOpen, setPitchOpen] = useState(false);
  const [pitchSaving, setPitchSaving] = useState(false);
  const [pitchError, setPitchError] = useState<string | null>(null);
  const [existingPostId, setExistingPostId] = useState<number | null>(null);
  const [pitchClocks, setPitchClocks] = useState<{ expiry?: string; confirmationDue?: string | null; availabilityExpiry?: string | null } | null>(null);
  const [pitchClockNotice, setPitchClockNotice] = useState<string | null>(null);
  const [roleTitle, setRoleTitle] = useState<string>("New to pharmacy");
  const [explorerProfileId, setExplorerProfileId] = useState<number | null>(null);
  const [pitchForm, setPitchForm] = useState<PitchFormState>({
    headline: "",
    body: "",
    workTypes: [] as string[],
    postKind: "AVAILABILITY",
    streetAddress: "",
    suburb: "",
    state: "",
    postcode: "",
    openToTravel: false,
    travelStates: [] as string[],
    coverageRadiusKm: 30,
    latitude: null as number | null,
    longitude: null as number | null,
    googlePlaceId: "",
    availabilitySlots: [] as any[],
  });

  const [pitchSkills, setPitchSkills] = useState<string[]>([]);

  const [pitchReady, setPitchReady] = useState(false);
  const [pitchRead, setPitchRead] = useState<PitchReadState>("idle");
  const [calendarState, setPitchCalendarRead] = useState<PitchCalendarRead>({ status: "idle" });
  const pitchCalendarOwner = useRef<AbortSignal | null>(null);
  const pitchReadGeneration = useRef(0);
  const pitchCalendarRetrying = useRef(false);
  const [pendingPitch, setPendingPitch] = useState<PendingPitch | null>(null);
  const [pitchNeedsRecovery, setPitchNeedsRecovery] = useState(false);
  const pitchSavingRef = useRef(false);
  const reviewedPostId = useRef<number | undefined>(undefined);
  const pitchEnvironment = getApiConfig().baseURL;
  const pitchAccount = JSON.stringify([pitchEnvironment, user?.id, user?.role]);
  const pitchAccountRef = useRef(pitchAccount);
  const pitchAbortRef = useRef(new AbortController());
  if (pitchAccountRef.current !== pitchAccount) {
    pitchAbortRef.current.abort();
    pitchAbortRef.current = new AbortController();
  }
  pitchAccountRef.current = pitchAccount;
  const pitchCalendarRead: PitchCalendarRead = pitchCalendarOwner.current === pitchAbortRef.current.signal &&
    !pitchAbortRef.current.signal.aborted ? calendarState : { status: "idle" };
  useEffect(() => {
    if (pitchAbortRef.current.signal.aborted) pitchAbortRef.current = new AbortController();
    const controller = pitchAbortRef.current;
    return () => controller.abort();
  }, [pitchAccount]);
  const pendingStore = useMemo(() => user?.id
    ? createBrowserPendingPitchStore(pitchEnvironment, user.id) : null, [pitchEnvironment, user?.id]);



  const isExplorer = user?.role === "EXPLORER";
  const isPharmacist = user?.role === "PHARMACIST";
  const isOtherStaff = user?.role === "OTHER_STAFF";
  const [staffPublicAccess, setStaffPublicAccess] = useState(false);
  useEffect(() => {
    if (!isPharmacist && !isOtherStaff) { setStaffPublicAccess(false); return; }
    let active = true;
    const checkAccess = async () => {
      try {
        const profile: any = await getOnboarding(isPharmacist ? "pharmacist" : "otherstaff");
        if (active) setStaffPublicAccess(canPublishTalent(user, profile, todayIso()));
      } catch { if (active) setStaffPublicAccess(false); }
    };
    void checkAccess();
    window.addEventListener("onboarding-updated", checkAccess);
    return () => { active = false; window.removeEventListener("onboarding-updated", checkAccess); };
  }, [isPharmacist, isOtherStaff, user?.id, user?.is_mobile_verified]);
  const showPitchButton =
    !publicMode &&
    user?.role &&
    (isExplorer || ((isPharmacist || isOtherStaff) && staffPublicAccess));

  const resetPitchForm = useCallback(() => {
    setPitchClocks(null);
    setPitchClockNotice(null);
      setPitchForm({
        headline: "",
        body: "",
        workTypes: [] as string[],
        postKind: "AVAILABILITY",
        streetAddress: "",
        suburb: "",
      state: "",
      postcode: "",
      openToTravel: false,
      travelStates: [] as string[],
      coverageRadiusKm: 30,
      latitude: null,
      longitude: null,
      googlePlaceId: "",
      availabilitySlots: [],
    });
    setExplorerProfileId(null);
    setExistingPostId(null);
    setRoleTitle("New to pharmacy");
    setPitchSkills([]);
  }, []);

  const loadPitchDefaults = useCallback(async () => {
    if (!user) return;
    const request = ++pitchReadGeneration.current;
    const signal = pitchAbortRef.current.signal;
    const isCurrent = () => pitchAccountRef.current === pitchAccount && !signal.aborted && pitchReadGeneration.current === request;
    pitchCalendarOwner.current = signal;
    pitchCalendarRetrying.current = false;
    setPitchRead("loading");
    setPitchCalendarRead({ status: "idle" });
    setPitchReady(false);
    setPitchNeedsRecovery(false);
    setPendingPitch(null);
    setPitchError(null);
    resetPitchForm();
    let onboardingSkills: string[] = [];
    try {
      let storageFailed = false;
      const pending = await pendingStore?.read().catch(() => { storageFailed = true; return null; });
      if (!isCurrent()) return;
      setPendingPitch(pending ?? null);
      if (pending && !pending.acknowledged) {
        const payload = pending.exactPayload as Record<string, any>;
        setPitchForm((prev) => ({ ...prev,
          headline: payload.headline || "", body: payload.body || "", workTypes: payload.work_types || [],
          postKind: payload.post_kind || "AVAILABILITY", suburb: payload.location_suburb || "",
          state: payload.location_state || "", postcode: payload.location_postcode || "",
          openToTravel: Boolean(payload.open_to_travel), coverageRadiusKm: payload.coverage_radius_km || 30,
          availabilitySlots: (payload.availability_days || []).map(mapSavedPitchSlot),
        }));
        setPitchNeedsRecovery(Boolean(pending.terminalCode || pending.rejected));
        setPitchError(pending.rejected
          ? "This pitch was refused. Review it before correcting the details."
          : pending.terminalCode
          ? "This save needs review. Open your original pitch before starting another one."
          : "A pitch save is pending. Retry sends the original details shown here, including the original dates.");
        setPitchReady(true);
        setPitchRead("idle");
        return;
      }
      if (isExplorer) {
        const onboarding: any = await getOnboarding("explorer");
        if (!isCurrent()) return;
        setRoleTitle(
          (onboarding?.role_type || "New to pharmacy")
            .replace("_", " ")
            .toLowerCase()
            .replace(/(^|\s)\S/g, (t: string) => t.toUpperCase())
        );
        setExplorerProfileId(onboarding?.id ?? null);
        setPitchForm((prev) => ({
          ...prev,
          body: onboarding?.short_bio || "",
          streetAddress: onboarding?.street_address || "",
          suburb: onboarding?.suburb || "",
          state: onboarding?.state || "",
          postcode: onboarding?.postcode || "",
          openToTravel: Boolean(onboarding?.open_to_travel),
          travelStates: Array.isArray(onboarding?.travel_states) ? onboarding.travel_states : [],
          coverageRadiusKm: onboarding?.coverage_radius_km || 30,
          latitude: onboarding?.latitude ? Number(onboarding.latitude) : null,
          longitude: onboarding?.longitude ? Number(onboarding.longitude) : null,
          googlePlaceId: onboarding?.google_place_id || "",
        }));
        setPitchSkills(Array.isArray(onboarding?.interests) ? onboarding.interests : []);
      } else if (isPharmacist) {
        const onboarding: any = await getOnboarding("pharmacist");
        if (!isCurrent()) return;
        setRoleTitle("Pharmacist");
        onboardingSkills = Array.isArray(onboarding?.skills) ? onboarding.skills : [];
        setPitchForm((prev) => ({
          ...prev,
          body: onboarding?.short_bio || "",
          streetAddress: onboarding?.street_address || "",
          suburb: onboarding?.suburb || "",
          state: onboarding?.state || "",
          postcode: onboarding?.postcode || "",
          openToTravel: Boolean(onboarding?.open_to_travel),
          travelStates: Array.isArray(onboarding?.travel_states) ? onboarding.travel_states : [],
          coverageRadiusKm: onboarding?.coverage_radius_km || 30,
          latitude: onboarding?.latitude ? Number(onboarding.latitude) : null,
          longitude: onboarding?.longitude ? Number(onboarding.longitude) : null,
          googlePlaceId: onboarding?.google_place_id || "",
        }));
      } else if (isOtherStaff) {
        const onboarding: any = await getOnboarding("other_staff");
        if (!isCurrent()) return;
        setRoleTitle(otherStaffRoleLabel(onboarding?.role_type));
        onboardingSkills = Array.isArray(onboarding?.skills) ? onboarding.skills : [];
        setPitchForm((prev) => ({
          ...prev,
          body: onboarding?.short_bio || "",
          streetAddress: onboarding?.street_address || "",
          suburb: onboarding?.suburb || "",
          state: onboarding?.state || "",
          postcode: onboarding?.postcode || "",
          openToTravel: Boolean(onboarding?.open_to_travel),
          travelStates: Array.isArray(onboarding?.travel_states) ? onboarding.travel_states : [],
          coverageRadiusKm: onboarding?.coverage_radius_km || 30,
          latitude: onboarding?.latitude ? Number(onboarding.latitude) : null,
          longitude: onboarding?.longitude ? Number(onboarding.longitude) : null,
          googlePlaceId: onboarding?.google_place_id || "",
        }));
      }
      const mine = await getExplorerPostForEditing(reviewedPostId.current ?? pending?.resultId);
      if (!isCurrent()) return;
      if (mine) {
        const minePostKind =
          mine.postKind ||
          (mine.availabilityMode === "FULL_TIME_NOTICE" ? "FULL_TIME_APPLICATION" : "AVAILABILITY");
        setExistingPostId(mine.id);
        setPitchClocks({ expiry: mine.expiresAt, confirmationDue: mine.availabilityConfirmationDueAt, availabilityExpiry: mine.availabilityExpiresAt });
        setPitchForm((prev) => ({
          ...prev,
          headline: mine.headline || prev.headline,
          body: mine.body || prev.body,
          workTypes: mine.workTypes && mine.workTypes.length ? mine.workTypes : prev.workTypes,
          postKind: minePostKind,
          streetAddress: prev.streetAddress,
          suburb: mine.locationSuburb || prev.suburb,
          state: mine.locationState || prev.state,
          postcode: mine.locationPostcode || prev.postcode,
          openToTravel: mine.openToTravel != null ? Boolean(mine.openToTravel) : prev.openToTravel,
          coverageRadiusKm:
            mine.coverageRadiusKm != null ? Number(mine.coverageRadiusKm) : prev.coverageRadiusKm,
          availabilitySlots: minePostKind === "FULL_TIME_APPLICATION"
            ? []
            : Array.isArray(mine.availabilityDays) && mine.availabilityDays.length > 0 ? mine.availabilityDays.map(mapSavedPitchSlot).filter((slot: any) => slot.date >= todayIso()) : [],
        }));
      } else if (!storageFailed) {
        // This private read is only a prefill for a new draft. It never repairs or replaces a saved pitch.
        try {
          const inheritedSlots = mapAvailabilityToPitchSlots(await fetchUserAvailabilityService());
          if (!isCurrent()) return;
          if (inheritedSlots.length) setPitchForm((prev) => ({ ...prev, availabilitySlots: inheritedSlots }));
        } catch (err: unknown) {
          if (!isCurrent()) return;
          setPitchCalendarRead({ status: isPitchReadDenied(err) ? "denied" : "unavailable" });
        }
      }
      if (mine && Array.isArray(mine.skills) && mine.skills.length > 0) {
        setPitchSkills(mine.skills);
      } else if (onboardingSkills.length > 0) {
        setPitchSkills(onboardingSkills);
      }
      if (storageFailed && !mine) {
        setPitchNeedsRecovery(true);
        setPitchError("Browser storage is unavailable. Review your pitches before creating a new one.");
      }
      setPitchReady(true);
      setPitchRead("idle");
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setPitchRead(isPitchReadDenied(err) ? "denied" : "unavailable");
    }
  }, [user, isExplorer, isPharmacist, isOtherStaff, resetPitchForm, pendingStore, pitchAccount]);

  const retryPitchCalendar = async () => {
    if (!pitchReady || pitchNeedsRecovery || existingPostId || pitchCalendarRead.status !== "unavailable" ||
        pitchCalendarRetrying.current || pitchSavingRef.current) return;
    const request = pitchReadGeneration.current;
    const signal = pitchAbortRef.current.signal;
    const isCurrent = () => pitchAccountRef.current === pitchAccount && !signal.aborted && pitchReadGeneration.current === request;
    pitchCalendarRetrying.current = true;
    setPitchCalendarRead({ status: "loading" });
    try {
      const slots = mapAvailabilityToPitchSlots(await fetchUserAvailabilityService());
      if (isCurrent()) setPitchCalendarRead(slots.length ? { status: "ready", slots } : { status: "empty" });
    } catch (err: unknown) {
      if (isCurrent()) setPitchCalendarRead({ status: isPitchReadDenied(err) ? "denied" : "unavailable" });
    } finally {
      if (isCurrent()) pitchCalendarRetrying.current = false;
    }
  };

  const usePitchCalendarSlots = () => {
    if (pitchAccountRef.current !== pitchAccount || pitchAbortRef.current.signal.aborted ||
        !pitchReady || pitchNeedsRecovery || existingPostId || pitchSavingRef.current ||
        pitchCalendarRead.status !== "ready" || pitchForm.postKind !== "AVAILABILITY" || pitchForm.availabilitySlots.length) return;
    const { slots } = pitchCalendarRead;
    setPitchForm((prev) => prev.availabilitySlots.length || prev.postKind !== "AVAILABILITY"
      ? prev
      : { ...prev, availabilitySlots: slots });
    setPitchCalendarRead({ status: "idle" });
  };

  useEffect(() => {
    reviewedPostId.current = undefined;
    setPitchReady(false);
    setPitchSaving(false);
    setPendingPitch(null);
    if (pitchOpen) void loadPitchDefaults();
    return () => { pitchReadGeneration.current += 1; };
  }, [pitchOpen, loadPitchDefaults]);

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (pitchOpen && !pitchSavingRef.current && (event.key === pendingStore?.scope || event.key === null)) {
        void loadPitchDefaults();
      }
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [pitchOpen, pendingStore, loadPitchDefaults]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shouldOpen =
      params.get("publish_availability") === "1" ||
      params.get("pitch") === "1";
    if (!shouldOpen || publicMode || !showPitchButton) return;
    setPitchOpen(true);
    params.delete("publish_availability");
    params.delete("pitch");
    navigate(
      { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
      { replace: true }
    );
  }, [location.pathname, location.search, navigate, publicMode, showPitchButton]);

  const updateOnboardingLocationPrefs = useCallback(async () => {
    const safeRole = isOtherStaff ? "otherstaff" : isPharmacist ? "pharmacist" : "explorer";
    const form = new FormData();
    form.append("street_address", pitchForm.streetAddress || "");
    form.append("suburb", pitchForm.suburb || "");
    form.append("state", pitchForm.state || "");
    form.append("postcode", pitchForm.postcode || "");
    form.append("open_to_travel", pitchForm.openToTravel ? "true" : "false");
    form.append("travel_states", JSON.stringify(pitchForm.travelStates || []));
    form.append("coverage_radius_km", String(pitchForm.coverageRadiusKm || 0));
    if (pitchForm.latitude != null) form.append("latitude", String(pitchForm.latitude));
    if (pitchForm.longitude != null) form.append("longitude", String(pitchForm.longitude));
    if (pitchForm.googlePlaceId) form.append("google_place_id", pitchForm.googlePlaceId);

    await updateOnboardingForm(safeRole, form);
  }, [isOtherStaff, isPharmacist, pitchForm]);

  const handlePitchRecovery = async () => {
    if (!pendingStore || pitchSavingRef.current) return;
    const isCurrent = () => pitchAccountRef.current === pitchAccount && !pitchAbortRef.current.signal.aborted;
    pitchSavingRef.current = true;
    setPitchSaving(true);
    try {
      let pending: PendingPitch | null;
      try { pending = await pendingStore.read(); }
      catch {
        if (!isCurrent()) return;
        const mine = await getExplorerPostForEditing();
        if (!isCurrent()) return;
        if (!window.confirm(mine
          ? "A saved pitch was found. Confirm you have reviewed your saved pitches and want to recover by editing it."
          : "No saved pitch was found. Confirm you have reviewed your pitches and want to start a new posting intention.")) return;
        await pendingStore.recoverCorruptAfterReview();
        reviewedPostId.current = mine?.id;
        await loadPitchDefaults();
        return;
      }
      if (!isCurrent()) return;
      if (!pending) { await loadPitchDefaults(); return; }
      if (pending.rejected) {
        if (!window.confirm("The server refused this pitch without saving it. Start a corrected posting intention?")) return;
        await pendingStore.resolve(pending.key);
        if (!isCurrent()) return;
        setPendingPitch(null);
        setPitchNeedsRecovery(false);
        setPitchError(null);
        return;
      }
      if (!pending.resultId) throw new Error("Retry the pending save before starting another pitch.");
      let original = null;
      try { original = await getExplorerPostForEditing(pending.resultId); }
      catch (err: any) { if (err?.status !== 404) throw err; }
      if (!isCurrent()) return;
      if (!original && !window.confirm("The original pitch no longer exists. Start a new posting intention?")) return;
      if (!pending.acknowledged && !pending.terminalCode) throw new Error("Retry the pending save first.");
      await pendingStore.resolve(pending.key);
      if (!isCurrent()) return;
      reviewedPostId.current = original?.id;
      await loadPitchDefaults();
    } catch (err: any) {
      if (isCurrent()) setPitchError(err?.message || "Could not review your original pitch.");
    } finally {
      pitchSavingRef.current = false;
      if (isCurrent()) setPitchSaving(false);
    }
  };

  const handlePitchClock = async (operation: "renew" | "confirm") => {
    if (!existingPostId || !pitchClocks || pitchSavingRef.current || !pitchReady || pitchNeedsRecovery || (pendingPitch && !pendingPitch.acknowledged)) return;
    const account = pitchAccount;
    const signal = pitchAbortRef.current.signal;
    const isCurrent = () => pitchAccountRef.current === account && !signal.aborted;
    pitchSavingRef.current = true;
    setPitchSaving(true);
    setPitchError(null);
    setPitchClockNotice(null);
    try {
      if (operation === "confirm") {
        const result = await confirmExplorerAvailability(existingPostId, signal);
        if (!isCurrent()) return;
        setPitchClocks({ expiry: result.expires_at, confirmationDue: result.availability_confirmation_due_at, availabilityExpiry: result.availability_expires_at });
        setPitchClockNotice("Availability confirmed. Your listing renewal date is unchanged.");
      } else {
        const result = await renewExplorerPost(existingPostId, signal);
        if (!isCurrent()) return;
        setPitchClocks((prev) => ({ ...prev, expiry: result.expires_at }));
        setPitchClockNotice("Listing renewed for 30 days. Availability confirmation is separate.");
      }
      await reload().catch(() => undefined);
    } catch (err: any) {
      if (isCurrent()) setPitchError(err?.payload?.detail || err?.message || "Could not update your listing. Try again.");
    } finally {
      pitchSavingRef.current = false;
      if (isCurrent()) setPitchSaving(false);
    }
  };

  const handlePitchSave = async () => {
    if (pitchSavingRef.current || !pendingStore || !pitchReady) return;
    const isCurrent = () => pitchAccountRef.current === pitchAccount && !pitchAbortRef.current.signal.aborted;
    const assertAccount = () => { if (!isCurrent()) throw new Error("Your account changed. Reopen your pitch to continue."); };
    pitchSavingRef.current = true;
    setPitchSaving(true);
    setPitchError(null);
    try {
      const pending = existingPostId ? null : await pendingStore.read();
      assertAccount();
      if (pending && (!pending.acknowledged || pending.resultId !== existingPostId)) {
        setPendingPitch(pending);
        const id = await sendPendingPitch(pendingStore, pending, isCurrent, pitchAbortRef.current.signal);
        assertAccount();
        setExistingPostId(id);
        setPitchOpen(false);
        await reload();
        return;
      }
      if (pitchForm.openToTravel && (pitchForm.travelStates || []).length === 0) {
        setPitchError("Select at least one travel state.");
        setPitchSaving(false);
        return;
      }
      await updateOnboardingLocationPrefs();
      assertAccount();

      const isFullTimeApplication = pitchForm.postKind === "FULL_TIME_APPLICATION";
      const normalizedWorkTypes = isFullTimeApplication
        ? Array.from(new Set([...(pitchForm.workTypes || []), "FULL_TIME"]))
        : pitchForm.workTypes;
      const normalizedHeadline =
        pitchForm.headline.trim() ||
        (isFullTimeApplication ? `${roleTitle || "Talent"} profile` : `${roleTitle || "Talent"} availability`);
      const availabilityDays = isFullTimeApplication
        ? []
        : (pitchForm.availabilitySlots || [])
          .filter((entry: any) => entry && entry.date && String(entry.date) >= todayIso())
          .map((entry: any) => ({
            date: String(entry.date),
            start_time: entry.startTime || entry.start_time || null,
            end_time: entry.endTime || entry.end_time || null,
            is_all_day: Boolean(entry.isAllDay ?? entry.is_all_day),
            startTime: entry.startTime || entry.start_time || null,
            endTime: entry.endTime || entry.end_time || null,
            isAllDay: Boolean(entry.isAllDay ?? entry.is_all_day),
            notes: entry.notes || '',
          }));
      if (isExplorer) {
        if (isFullTimeApplication && !pitchForm.headline.trim() && !pitchForm.body.trim()) {
          setPitchError("Please add a headline or some text.");
          setPitchSaving(false);
          return;
        }
          const payload: Record<string, any> = {
            headline: normalizedHeadline,
            body: pitchForm.body.trim(),
            role_category: "EXPLORER",
            work_types: normalizedWorkTypes.length > 0 ? normalizedWorkTypes : undefined,
            post_kind: pitchForm.postKind,
            skills: pitchSkills.length > 0 ? pitchSkills : undefined,
            location_suburb: pitchForm.suburb || undefined,
            location_state: pitchForm.state || undefined,
            location_postcode: pitchForm.postcode || undefined,
            open_to_travel: pitchForm.openToTravel,
            coverage_radius_km: pitchForm.coverageRadiusKm,
            availability_days: availabilityDays,
            availability_mode: isFullTimeApplication ? "FULL_TIME_NOTICE" : availabilityDays.length > 0 ? "CASUAL_CALENDAR" : null,
            availability_summary: isFullTimeApplication ? "Open to anytime" : undefined,
          };
        if (explorerProfileId) payload.explorer_profile = explorerProfileId;
        if (existingPostId) {
          await updateExplorerPost(existingPostId, payload);
        } else {
          const intent = await pendingStore.acquire(payload, user!.role);
          assertAccount();
          setPendingPitch(intent);
          const id = await sendPendingPitch(pendingStore, intent, isCurrent, pitchAbortRef.current.signal);
          assertAccount();
          setExistingPostId(id);
        }
      } else {
          const payload: Record<string, any> = {
            headline: normalizedHeadline,
            body: pitchForm.body || "",
            role_category: isPharmacist ? "PHARMACIST" : "OTHER_STAFF",
            role_title: roleTitle || "",
            work_types: normalizedWorkTypes.length > 0 ? normalizedWorkTypes : undefined,
            post_kind: pitchForm.postKind,
            skills: pitchSkills.length > 0 ? pitchSkills : undefined,
            location_suburb: pitchForm.suburb || undefined,
            location_state: pitchForm.state || undefined,
          location_postcode: pitchForm.postcode || undefined,
          open_to_travel: pitchForm.openToTravel,
            coverage_radius_km: pitchForm.coverageRadiusKm,
            is_anonymous: true,
            availability_days: availabilityDays,
            availability_mode: isFullTimeApplication ? "FULL_TIME_NOTICE" : availabilityDays.length > 0 ? "CASUAL_CALENDAR" : null,
            availability_summary: isFullTimeApplication ? "Open to anytime" : undefined,
          };
        if (existingPostId) {
          await updateExplorerPost(existingPostId, payload);
        } else {
          const intent = await pendingStore.acquire(payload, user!.role);
          assertAccount();
          setPendingPitch(intent);
          const id = await sendPendingPitch(pendingStore, intent, isCurrent, pitchAbortRef.current.signal);
          assertAccount();
          setExistingPostId(id);
        }
      }
      assertAccount();
      setPitchOpen(false);
      await reload();
    } catch (err: any) {
      if (!isCurrent()) return;
      const detail = err?.payload || err?.response?.data || err?.data;
      if (!existingPostId && !detail && !err?.status) {
        try { await pendingStore.read(); }
        catch { if (isCurrent()) setPitchNeedsRecovery(true); }
        if (!isCurrent()) return;
      }
      if (!existingPostId && err?.status === 400 && detail?.code !== "IDEMPOTENCY_KEY_REQUIRED") {
        try {
          const pending = await pendingStore.read();
          if (!isCurrent()) return;
          if (pending?.rejected) {
            setPendingPitch(pending);
            setPitchNeedsRecovery(true);
          }
        } catch {
          if (isCurrent()) setPitchError("Browser storage is unavailable. Retry to review the same pitch.");
          return;
        }
      }
      if (!existingPostId && ["IDEMPOTENCY_PAYLOAD_MISMATCH", "PITCH_DELETED", "IDEMPOTENCY_REPLAY_EXPIRED"].includes(detail?.code)) {
        try {
          const pending = await pendingStore.read();
          if (!isCurrent()) return;
          if (pending?.terminalCode) {
            setPendingPitch(pending);
            setPitchNeedsRecovery(true);
          }
        } catch {
          if (isCurrent()) setPitchError("The save needs review, but browser storage is unavailable. Retry to review the same pitch.");
          return;
        }
      }
      if (typeof detail?.detail === "string") {
        setPitchError(detail.detail);
      } else if (detail && typeof detail === "object") {
        const fieldMessages = Object.entries(detail)
          .map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
          .join(" ");
        setPitchError(fieldMessages || "Failed to save pitch.");
      } else {
        setPitchError(err?.message || "Failed to save pitch.");
      }
    } finally {
      pitchSavingRef.current = false;
      if (isCurrent()) setPitchSaving(false);
    }
  };

  const renderCandidateList = () => {
    if (serverFeed && !publicMode && feed.accessDenied && isOtherStaff &&
      /^\/dashboard\/otherstaff\/interests\/?$/.test(location.pathname)) {
      return <DashboardContentState
        kind="error"
        title="Talent profiles aren’t available for this sign-in"
        description="You can still open your staff overview."
        actionLabel="Open overview"
        onAction={() => navigate('/dashboard/otherstaff/overview')}
        stableActionFocus
      />;
    }
    if (pagedCandidates.length > 0) {
      return pagedCandidates.map((candidate) => (
        <TalentCardV2
          key={candidate.id}
          candidate={candidate}
          onViewCalendar={handleViewCalendar}
          onToggleLike={handleToggleLike}
          onRequestBooking={handleBookTalent}
          canViewAvailability={!publicMode}
          canRequestBooking={canRequestBooking}
        />
      ));
    }
    if (loading) {
      return <DashboardContentState kind="loading" title="Loading talent profiles" />;
    }
    if (error) {
      return (
        <DashboardContentState
          kind="error"
          title="We couldn't load talent profiles"
          description="Check your connection and try again."
          actionLabel={serverFeed ? "Try again" : undefined}
          onAction={serverFeed ? () => { void reload(); } : undefined}
        />
      );
    }
    const filtered = activeFilterCount > 0;
    if (publicMode && referenceCode && !filtered) {
      return <DashboardContentState
        kind="empty"
        title="This talent profile is unavailable"
        description="You can return to the talent board to see other published profiles."
        actionLabel="Browse public talent"
        onAction={() => navigate('/talent/public-board')}
      />;
    }
    return (
      <DashboardContentState
        kind="empty"
        title={filtered ? "No candidates match your filters" : "No published talent yet"}
        description={
          filtered
            ? "Adjust your role, location, skills or availability filters."
            : "Verified talent profiles will appear here once published."
        }
        actionLabel={filtered ? "Reset filters" : undefined}
        onAction={filtered ? clearAllFilters : undefined}
      />
    );
  };

  return (
    <Box sx={{ width: "100%", color: "text.primary" }}>
      {talentOffer?.candidate.referenceCode && (
        <TalentOfferDialog
          reference={talentOffer.candidate.referenceCode}
          role={resolveTalentBookingRole(talentOffer.candidate.rawRoleCategory,
            talentOffer.candidate.explorerRoleType, talentOffer.candidate.role) || undefined}
          dates={talentOffer.dates}
          onClose={() => setTalentOffer(null)}
          onCreateDirect={talentOffer.candidate.authorUserId || talentOffer.candidate.explorerUserId ? () => {
            handleRequestBooking(talentOffer.candidate, talentOffer.dates, true);
            setTalentOffer(null);
          } : undefined}
        />
      )}
      {selectedCalendarCandidate && (
        <AvailabilitySidebar
          candidate={selectedCalendarCandidate}
          onClose={() => setSelectedCalendarCandidate(null)}
          canRequestBooking={canRequestBooking}
          onRequestBooking={handleRequestBooking}
          currentUserId={user?.id ?? null}
        />
      )}

      <Box sx={{ width: "100%" }}>
        {!publicMode && (isPharmacist || isOtherStaff) && !staffPublicAccess && (
          <Alert
            severity="info"
            sx={{ mb: 2 }}
            action={<Button color="inherit" size="small" onClick={() => navigate(`/dashboard/${isPharmacist ? "pharmacist" : "otherstaff"}/onboarding`)}>Verify profile</Button>}
          >
            Your pharmacy invitation gives you team access. Verify your public profile to publish your availability here.
          </Alert>
        )}
        {error && pagedCandidates.length > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }} action={serverFeed ? <Button color="inherit" size="small" onClick={() => { void reload(); }}>Try again</Button> : undefined}>
            We couldn't refresh talent profiles. Showing the last results.
          </Alert>
        )}

        <PageHeader
          title="Find talent"
          subtitle={
            <>
              <Box component="span" aria-live="polite">
                {loading
                  ? "Finding published profiles…"
                  : error && pagedCandidates.length === 0
                  ? "Browse verified pharmacy professionals and request a booking."
                  : `${resultCount} ${resultCount === 1 ? "profile matches" : "profiles match"} your filters`}
              </Box>
              <Box component="span" sx={{ display: "inline-block", ml: 1 }}>
                <BadgeGuideLink />
              </Box>
            </>
          }
          actions={
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
              <Button
                variant="outlined"
                startIcon={<SlidersHorizontal size={16} />}
                onClick={() => setIsSidebarOpen(true)}
                sx={{ display: { lg: "none" }, minHeight: 44 }}
              >
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </Button>
              {!publicMode && showPitchButton && (
                <Button variant="contained" startIcon={<Megaphone size={16} />} onClick={() => setPitchOpen(true)} sx={{ minHeight: 44 }}>
                  {existingPostId ? "Update my pitch" : "Publish your availability"}
                </Button>
              )}
            </Stack>
          }
        />

        <Stack direction={{ xs: "column", lg: "row" }} spacing={3} alignItems={{ xs: "stretch", lg: "flex-start" }} sx={{ width: "100%" }}>
          <Drawer
            anchor="left"
            open={isSidebarOpen}
            onClose={() => setIsSidebarOpen(false)}
            sx={{ display: { lg: "none" } }}
          >
            <Box sx={{ width: { xs: "min(100vw, 360px)", sm: 360 }, maxWidth: "100vw" }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", p: 2 }}>
                <Typography component="h2" sx={{ fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: 20 }}>Filters</Typography>
                <IconButton onClick={() => setIsSidebarOpen(false)} aria-label="Close talent filters">
                  <CloseIcon />
                </IconButton>
              </Box>
              <Divider />
              <FiltersSidebar
          allowSaved={!publicMode}
                filters={filters}
                onChange={setFilters}
                roleOptions={roleOptions}
                stateOptions={stateOptions}
                workTypeOptions={allWorkTypes}
                roleSkillOptions={roleSkillOptions}
                softwareOptions={softwareOptions}
                expandedRoleSkills={expandedRoleSkills}
                onToggleRoleSkillExpand={toggleRoleSkillExpand}
              />
              <Box sx={{ position: "sticky", bottom: 0, px: 2, py: 1.5, borderTop: "1px solid var(--ct-border-color)", bgcolor: "var(--ct-surface-bg)" }}>
                <Button variant="contained" fullWidth onClick={() => setIsSidebarOpen(false)} sx={{ minHeight: 44 }}>
                  Show {processedCandidates.length} {resultCount === 1 ? "profile" : "profiles"}
                </Button>
              </Box>
            </Box>
          </Drawer>

          <Paper
            component="aside"
            aria-label="Talent filters"
            variant="outlined"
            sx={{
              width: 320,
              flex: "0 0 320px",
              minWidth: 0,
              display: { xs: "none", lg: "block" },
              borderRadius: 3,
              bgcolor: "background.paper",
              borderColor: "divider",
              boxShadow: "none",
              alignSelf: "flex-start",
              position: "relative",
              maxHeight: "none",
              overflow: "visible",
            }}
          >
            <FiltersSidebar
          allowSaved={!publicMode}
              filters={filters}
              onChange={setFilters}
              roleOptions={roleOptions}
              stateOptions={stateOptions}
              workTypeOptions={allWorkTypes}
              roleSkillOptions={roleSkillOptions}
              softwareOptions={softwareOptions}
              expandedRoleSkills={expandedRoleSkills}
              onToggleRoleSkillExpand={toggleRoleSkillExpand}
            />
          </Paper>

          <Box sx={{ flex: 1, minWidth: 0 }}>
            {activeFilterCount > 0 && (
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center" sx={{ mb: 2 }}>
                {filters.willingToTravel && (
                  <Chip label="Open to travel" onDelete={() => toggleBooleanFilter("willingToTravel")} />
                )}
                {filters.placementSeeker && (
                  <Chip label="Students & interns" onDelete={() => toggleBooleanFilter("placementSeeker")} />
                )}
                {(filters.availabilityStart || filters.availabilityEnd) && (
                  <Chip
                    label={`Available ${filters.availabilityStart ?? "any time"} to ${filters.availabilityEnd ?? "any time"}`}
                    onDelete={() =>
                      setFilters((prev) => ({ ...prev, availabilityStart: null, availabilityEnd: null }))
                    }
                  />
                )}
                {filters.roles.map((r: string) => (
                  <Chip key={r} label={r} onDelete={() => toggleFilter("roles", r)} />
                ))}
                {filters.skills.map((s: string) => (
                  <Chip key={s} label={resolveTalentSkillLabel(s)} onDelete={() => toggleFilter("skills", s)} />
                ))}
                <Button size="small" onClick={clearAllFilters} sx={{ ml: "auto", minHeight: 32 }}>
                  Clear all
                </Button>
              </Stack>
            )}

            <Stack spacing={2} sx={{ pb: 3 }} aria-live="polite">
              {renderCandidateList()}
            </Stack>
            {pageCount > 1 && (
              <Stack alignItems="center" sx={{ mt: 2 }}>
                <Pagination count={pageCount} page={page} onChange={(_, value) => setPage(value)} aria-label="Talent results pages" />
              </Stack>
            )}
          </Box>
        </Stack>
      </Box>


      {!publicMode && (
        <PitchDialog
          open={pitchOpen}
          onClose={() => setPitchOpen(false)}
          onSave={handlePitchSave}
          pitchClocks={pitchClocks}
          pitchClockNotice={pitchClockNotice}
          onRenewPitch={() => void handlePitchClock('renew')}
          onConfirmAvailability={() => void handlePitchClock('confirm')}
          onDelete={async () => {
            if (!existingPostId) return;
            const account = pitchAccount;
            await deleteExplorerPost(existingPostId);
            if (pitchAccountRef.current !== account) return;
            const pending = await pendingStore?.read().catch(() => null);
            if (pending?.acknowledged && pending.resultId === existingPostId) await pendingStore?.resolve(pending.key).catch((error) => console.warn("Unable to clear deleted pitch intent", error));
            if (pitchAccountRef.current !== account) return;
            setExistingPostId(null);
            setPitchOpen(false);
            await reload();
          }}
          isExplorer={isExplorer}
          existingPostId={existingPostId}
          pitchForm={pitchForm}
          setPitchForm={setPitchForm}
          pitchError={pitchError}
          pitchRead={pitchRead}
          pitchCalendarRead={pitchCalendarRead}
          onReloadPitch={() => void loadPitchDefaults()}
          onReloadCalendar={() => void retryPitchCalendar()}
          onUseCalendar={usePitchCalendarSlots}
          pitchSaving={pitchSaving}
          saveDisabled={!pitchReady || pitchNeedsRecovery}
          pendingSave={Boolean(pendingPitch && !pendingPitch.acknowledged)}
          onRecover={pitchNeedsRecovery ? handlePitchRecovery : undefined}
        />
      )}

      <Dialog
        open={isPostShiftModalOpen}
        onClose={handleClosePostShiftModal}
        fullWidth
        maxWidth="lg"
        PaperProps={{
          sx: {
            width: { xs: "100vw", sm: "96vw", lg: "92vw", xl: "1320px" },
            maxWidth: "none",
            maxHeight: { xs: "100dvh", sm: "94dvh" },
            m: { xs: 0, sm: 2 },
            borderRadius: { xs: 0, sm: 3 },
            overflow: "hidden",
            display: "flex",
          },
        }}
      >
        <Box sx={{ flex: 1, minHeight: 0, maxHeight: { xs: "100dvh", sm: "94dvh" }, overflow: "auto", bgcolor: "background.default" }}>
          <Suspense fallback={<DashboardContentState kind="loading" title="Loading shift form" compact />}><PostShiftPage onCompleted={handlePostShiftCompleted} /></Suspense>
        </Box>
      </Dialog>
    </Box>
  );

};

export default TalentBoard;
