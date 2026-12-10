import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AlertTitle, Box, Button, Typography } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '@chemisttasker/shared-core';
import RouteLoadingState from '../../../../components/ui/RouteLoadingState';
import { useAuth } from '../../../../contexts/AuthContext';

import {
  createHubGroup,
  deleteHubGroup,
  fetchHubContext,
  fetchHubGroup,
  fetchOrganizationMembers,
  fetchPharmacyGroupMembers,
  updateHubGroup,
} from '../../../../api/hub';
import type {
  HubChemistTaskerHub,
  HubContext,
  HubGroup,
  HubGroupMemberOption,
  HubGroupPayload,
  HubOrganization,
  HubPharmacy,
} from '../../../../types/hub';
import { CreateGroupModal, type GroupModalFormValues, type GroupModalScope } from './HubGroupModal';
import { PharmacyProfileModal, OrganizationProfileModal } from './HubProfileModals';
import { InternalSidebar } from './HubSidebar';
import {
  ChemistTaskerHubContent,
  GroupContent,
  HomePageContent,
  OrgGroupContent,
  OrgHomePageContent,
} from './HubSections';

type ActiveGroupModal = {
  title: string;
  scope: GroupModalScope;
  mode: 'create' | 'edit';
  group?: HubGroup;
};

type SelectedView =
  | { type: 'home'; id: number | string }
  | { type: 'orgHome'; id: number | string }
  | { type: 'group'; id: number | string }
  | { type: 'orgGroup'; id: number | string }
  | { type: 'platformHome'; id: number | string };

export default function HubPage() {
  const [memberCounts, setMemberCounts] = useState<Record<string, number>>({});
  const rememberCount = useCallback((key: string) => (count: number) =>
    setMemberCounts((prev) => (prev[key] === count ? prev : { ...prev, [key]: count })), []);
  const theme = useTheme();
  const { user } = useAuth();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [searchParams, setSearchParams] = useSearchParams();
  const [hubContext, setHubContext] = useState<HubContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [contextReadFailure, setContextReadFailure] = useState<'unavailable' | 'denied' | null>(null);
  const [contextReadAttempt, setContextReadAttempt] = useState(0);
  const recoveryFocus = useRef<{ query: string; trigger: HTMLButtonElement } | null>(null);
  const readyMain = useRef<HTMLElement | null>(null);
  const retryControl = useRef<HTMLButtonElement | null>(null);
  const accessHeading = useRef<HTMLHeadingElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<number | null>(null);
  const [selectedView, setSelectedView] = useState<SelectedView>({ type: 'home', id: 'home' });
  const [isInternalSidebarOpen, setIsInternalSidebarOpen] = useState(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [groupModal, setGroupModal] = useState<ActiveGroupModal | null>(null);
  const [pharmacyProfileModalOpen, setPharmacyProfileModalOpen] = useState(false);
  const [organizationProfileModalOpen, setOrganizationProfileModalOpen] = useState(false);
  const [resolvedTargetPostId, setResolvedTargetPostId] = useState<number | null>(null);

  const targetPostId = useMemo(() => {
    const raw = searchParams.get('post');
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }, [searchParams]);

  useEffect(() => {
    setResolvedTargetPostId(targetPostId);
  }, [targetPostId]);

  const clearDeepLinkParams = useCallback(() => {
    if (!searchParams.get('post')) return;
    const nextParams = new URLSearchParams(searchParams);
    // Consuming the highlight does not leave the Hub that owns the post.
    nextParams.delete('post');
    setSearchParams(nextParams, { replace: true });
    setResolvedTargetPostId(null);
  }, [searchParams, setSearchParams]);

  const scope = searchParams.get('scope') ?? (
    searchParams.get('workspace') === 'internal' && searchParams.has('pharmacy_id')
      ? 'pharmacy'
      : null
  );
  const pharmacyParam = searchParams.get('pharmacy_id');
  const organizationParam = searchParams.get('organization_id');
  const groupParam = searchParams.get('group_id');
  const platformParam = searchParams.get('platform_hub');

  const getScopedViewFromSearch = useCallback((data: HubContext): SelectedView | null => {
    // The dashboard pharmacy selector uses workspace/pharmacy_id. Explicit hub
    // deep links still take precedence for posts, groups and organisations.
    if (!scope) return null;

    if (scope === 'pharmacy') {
      const pharmacyId = Number(pharmacyParam);
      if (Number.isFinite(pharmacyId) && data.pharmacies.some((item) => item.id === pharmacyId)) {
        setSelectedPharmacyId(pharmacyId);
        return { type: 'home', id: pharmacyId };
      }
    }

    if (scope === 'organization') {
      const organizationId = Number(organizationParam);
      if (Number.isFinite(organizationId) && data.organizations.some((item) => item.id === organizationId)) {
        return { type: 'orgHome', id: organizationId };
      }
    }

    if (scope === 'group') {
      const groupId = Number(groupParam);
      if (!Number.isFinite(groupId)) return null;
      // The backend also includes organization groups in communityGroups.
      if (data.organizationGroups.some((item) => item.id === groupId)) {
        return { type: 'orgGroup', id: groupId };
      }
      const communityGroup = data.communityGroups.find(
        (item) => item.id === groupId && !item.organizationId,
      );
      if (communityGroup) {
        setSelectedPharmacyId(communityGroup.pharmacyId);
        return { type: 'group', id: groupId };
      }
    }

    if (scope === 'platform') {
      const platformHub = platformParam;
      if (platformHub && data.chemisttaskerHubs?.some((item) => item.key === platformHub)) {
        return { type: 'platformHome', id: platformHub };
      }
    }

    return null;
  }, [scope, pharmacyParam, organizationParam, groupParam, platformParam]);

  // A second notification can change only the post query after the user manually
  // opened another hub. Re-select the linked view without refetching context.
  useEffect(() => {
    if (!targetPostId || !hubContext || loading || contextReadFailure) return;
    const scopedView = getScopedViewFromSearch(hubContext);
    if (scopedView) setSelectedView(scopedView);
  }, [targetPostId, hubContext, loading, contextReadFailure, getScopedViewFromSearch]);

  useEffect(() => {
    let active = true;
    const getHubContext = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await fetchHubContext();
        if (!active) return;
        setContextReadFailure(null);
        setHubContext(data);
        const scopedView = getScopedViewFromSearch(data);
        if (scopedView) {
          setSelectedView(scopedView);
        } else if (data.defaultPharmacyId) {
          setSelectedPharmacyId(data.defaultPharmacyId);
          setSelectedView({ type: 'home', id: data.defaultPharmacyId });
        } else if (data.pharmacies.length > 0) {
          setSelectedPharmacyId(data.pharmacies[0].id);
          setSelectedView({ type: 'home', id: data.pharmacies[0].id });
        } else if (data.defaultOrganizationId) {
          setSelectedView({ type: 'orgHome', id: data.defaultOrganizationId });
        } else if (data.organizations.length > 0) {
          setSelectedView({ type: 'orgHome', id: data.organizations[0].id });
        } else if (data.chemisttaskerHubs?.length) {
          setSelectedView({ type: 'platformHome', id: data.chemisttaskerHubs[0].key });
        }
      } catch (err) {
        if (!active) return;
        setContextReadFailure(err instanceof ApiError && err.status === 403 ? 'denied' : 'unavailable');
      } finally {
        if (active) setLoading(false);
      }
    };
    void getHubContext();
    return () => { active = false; };
  }, [contextReadAttempt, getScopedViewFromSearch]);

  const pharmacies = useMemo(() => hubContext?.pharmacies || [], [hubContext]);
  const communityGroups = useMemo(() => hubContext?.communityGroups || [], [hubContext]);
  const organizationGroups = useMemo(() => hubContext?.organizationGroups || [], [hubContext]);
  const filteredCommunityGroups = useMemo(
    () => communityGroups.filter((group) => !group.organizationId),
    [communityGroups],
  );
  const organizations = useMemo(() => hubContext?.organizations || [], [hubContext]);
  const chemisttaskerHubs = useMemo(() => hubContext?.chemisttaskerHubs || [], [hubContext]);

  const selectedPharmacy = useMemo(
    () => pharmacies.find((p) => p.id === selectedPharmacyId),
    [selectedPharmacyId, pharmacies],
  );

  const selectedOrganizationGroup = selectedView.type === 'orgGroup'
    ? organizationGroups.find((group) => group.id === selectedView.id)
    : undefined;
  const selectedOrganization = useMemo(() => {
    if (selectedView.type === 'orgGroup') {
      return organizations.find((org) => org.id === selectedOrganizationGroup?.organizationId) ?? null;
    }
    if (selectedView.type === 'orgHome') {
      return organizations.find((org) => org.id === selectedView.id) ?? null;
    }
    return organizations[0] ?? null;
  }, [organizations, selectedView, selectedOrganizationGroup]);

  const selectedChemistTaskerHub = useMemo(() => {
    if (selectedView.type !== 'platformHome') return null;
    return chemisttaskerHubs.find((hub) => hub.key === selectedView.id) ?? null;
  }, [chemisttaskerHubs, selectedView]);

  const selectedViewLabel = useMemo(() => {
    if (selectedView.type === 'home') {
      return selectedPharmacy?.name ?? 'Pharmacy Home';
    }
    if (selectedView.type === 'orgHome') {
      return selectedOrganization?.name ?? 'Organization Home';
    }
    if (selectedView.type === 'group') {
      return filteredCommunityGroups.find((group) => group.id === selectedView.id)?.name ?? 'Community Group';
    }
    if (selectedView.type === 'orgGroup') {
      return organizationGroups.find((group) => group.id === selectedView.id)?.name ?? 'Organization Group';
    }
    if (selectedView.type === 'platformHome') {
      return selectedChemistTaskerHub?.label ?? 'ChemistTasker Hub';
    }
    return 'Hub';
  }, [
    filteredCommunityGroups,
    organizationGroups,
    selectedChemistTaskerHub,
    selectedOrganization,
    selectedPharmacy,
    selectedView,
  ]);

  const isOrganizationContext = selectedView.type === 'orgHome' || selectedView.type === 'orgGroup';
  const filteredOrganizationGroups = useMemo(() => {
    if (!selectedOrganization) {
      return selectedView.type === 'orgGroup'
        ? organizationGroups.filter((group) => group.id === selectedView.id)
        : organizationGroups;
    }
    return organizationGroups.filter((group) => group.organizationId === selectedOrganization.id);
  }, [organizationGroups, selectedOrganization, selectedView]);

  const hasHubNavigation = Boolean(
    pharmacies.length || filteredCommunityGroups.length ||
    selectedOrganization || filteredOrganizationGroups.length || chemisttaskerHubs.length,
  );

  const currentPharmacyDetails = useMemo(() => {
    if (selectedView.type === 'home' && selectedPharmacy) {
      return {
        id: selectedPharmacy.id,
        coverImage: selectedPharmacy.coverImageUrl || '',
        about: selectedPharmacy.about || 'No description available.',
        name: selectedPharmacy.name,
        canManageProfile: selectedPharmacy.canManageProfile,
        canCreatePost: selectedPharmacy.canCreatePost,
        profilePhotoUrl: null,
      };
    }
    return null;
  }, [selectedView, selectedPharmacy]);

  const currentOrganizationDetails = useMemo(() => {
    if (selectedView.type === 'orgHome' && selectedOrganization) {
      const org = selectedOrganization;
      return {
        name: org.name,
        coverImage: org.coverImageUrl || '',
        about: org.about || 'No description available.',
        id: org.id,
        canManageProfile: org.canManageProfile,
        canCreatePost: true,
        profilePhotoUrl: null,
      };
    }
    return null;
  }, [selectedView, selectedOrganization]);

  const canCreateCommunityGroup = Boolean(selectedPharmacy?.canCreateGroup);
  const canCreateOrganizationGroup = Boolean(selectedOrganization?.canManageProfile);
  const canManagePharmacyProfile = Boolean(selectedPharmacy?.canManageProfile);
  const showOrgSettings = Boolean(
    selectedOrganization?.canManageProfile &&
      selectedOrganization?.isOrgAdmin &&
      isOrganizationContext,
  );
  const canPharmacyPost = Boolean(selectedPharmacy?.canCreatePost);

  const openPharmacyProfileModal = useCallback(() => {
    if (selectedPharmacy) setPharmacyProfileModalOpen(true);
  }, [selectedPharmacy]);

  const openOrganizationProfileModal = useCallback(() => {
    if (selectedOrganization) setOrganizationProfileModalOpen(true);
  }, [selectedOrganization]);

  const closePharmacyProfileModal = useCallback(() => setPharmacyProfileModalOpen(false), []);
  const closeOrganizationProfileModal = useCallback(() => setOrganizationProfileModalOpen(false), []);

  const handlePharmacyChange = useCallback((id: number) => {
    setSelectedPharmacyId(id);
    setSelectedView({ type: 'home', id });
    setIsMobileSidebarOpen(false);
  }, []);

  const handleSelectView = useCallback((view: SelectedView) => {
    setSelectedView(view);
    setIsMobileSidebarOpen(false);
  }, []);

  const pharmacyMembersLoader = useCallback((search?: string) => {
    if (!selectedPharmacyId) return Promise.resolve<HubGroupMemberOption[]>([]);
    return fetchPharmacyGroupMembers(selectedPharmacyId, search);
  }, [selectedPharmacyId]);

  const organizationMembersLoader = useCallback((search?: string) => {
    if (!selectedOrganization?.id) return Promise.resolve<HubGroupMemberOption[]>([]);
    return fetchOrganizationMembers(selectedOrganization.id, search);
  }, [selectedOrganization?.id]);

  const openCommunityGroupModal = useCallback(() => {
    if (!selectedPharmacyId || !canCreateCommunityGroup) return;
    setIsMobileSidebarOpen(false);
    setGroupModal({
      title: 'Create New Community Group',
      scope: { type: 'pharmacy', pharmacyId: selectedPharmacyId },
      mode: 'create',
    });
  }, [canCreateCommunityGroup, selectedPharmacyId]);

  const openOrganizationGroupModal = useCallback(() => {
    if (!selectedOrganization || !canCreateOrganizationGroup) return;
    setIsMobileSidebarOpen(false);
    setGroupModal({
      title: 'Create New Organization Group',
      scope: { type: 'organization', organizationId: selectedOrganization.id },
      mode: 'create',
    });
  }, [canCreateOrganizationGroup, selectedOrganization]);

  const closeGroupModal = useCallback(() => setGroupModal(null), []);

  const handleCreateGroupSubmit = useCallback(
    async (values: GroupModalFormValues, scope: GroupModalScope) => {
      const trimmedName = values.name.trim();
      if (!trimmedName) return;
      try {
        const payload: HubGroupPayload = {
          pharmacyId:
            scope.type === 'pharmacy'
              ? scope.pharmacyId
              : (() => {
                  const host = pharmacies.find((pharmacy) => pharmacy.organizationId === scope.organizationId);
                  if (!host) {
                    throw new Error('No pharmacy is linked to this organization yet.');
                  }
                  return host.id;
                })(),
          name: trimmedName,
        };
        if (scope.type === 'organization') {
          payload.organizationId = scope.organizationId;
        }
        const descriptionValue = values.description.trim();
        if (descriptionValue) payload.description = descriptionValue;
        if (values.memberIds.length) payload.memberIds = values.memberIds;

        const newGroup = await createHubGroup(payload);
        setHubContext((prev) => {
          if (!prev) return prev;
          if (scope.type === 'organization') {
            return { ...prev, organizationGroups: [...prev.organizationGroups, newGroup] };
          }
          return { ...prev, communityGroups: [...prev.communityGroups, newGroup] };
        });
        closeGroupModal();
        setSelectedView(scope.type === 'organization' ? { type: 'orgGroup', id: newGroup.id } : { type: 'group', id: newGroup.id });
      } catch (err) {
        console.error('Failed to create hub group:', err);
        setError(scope.type === 'organization' ? 'Failed to create organization group.' : 'Failed to create community group.');
      }
    },
    [pharmacies, closeGroupModal],
  );

  const handleRequestEditGroup = useCallback(async (group: HubGroup) => {
    try {
      const detailed = await fetchHubGroup(group.id, { includeMembers: true });
      const scope: GroupModalScope = detailed.organizationId
        ? { type: 'organization', organizationId: detailed.organizationId }
        : { type: 'pharmacy', pharmacyId: detailed.pharmacyId };
      setGroupModal({
        title: `Edit ${detailed.name}`,
        scope,
        mode: 'edit',
        group: detailed,
      });
    } catch (err) {
      console.error('Failed to load group details:', err);
      setError('Failed to load group details. Please try again.');
    }
  }, []);

  const handleEditGroupSubmit = useCallback(async (group: HubGroup, values: GroupModalFormValues) => {
    try {
      const payload: Partial<HubGroupPayload> = {
        name: values.name.trim(),
        description: values.description.trim() ? values.description.trim() : null,
        memberIds: values.memberIds,
      };
      const updatedGroup = await updateHubGroup(group.id, payload, { includeMembers: true });
      setHubContext((prev) =>
        prev
          ? {
              ...prev,
              communityGroups: prev.communityGroups.map((item) => (item.id === updatedGroup.id ? updatedGroup : item)),
              organizationGroups: prev.organizationGroups.map((item) => (item.id === updatedGroup.id ? updatedGroup : item)),
            }
          : prev,
      );
      closeGroupModal();
    } catch (err) {
      console.error('Failed to update group:', err);
      setError('Failed to update group. Please try again.');
    }
  }, [closeGroupModal]);

  const handleDeleteGroup = useCallback(async (group: HubGroup) => {
    const confirmed = window.confirm(`Delete the "${group.name}" group? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await deleteHubGroup(group.id);
      setHubContext((prev) =>
        prev
          ? {
              ...prev,
              communityGroups: prev.communityGroups.filter((item) => item.id !== group.id),
              organizationGroups: prev.organizationGroups.filter((item) => item.id !== group.id),
            }
          : prev,
      );
      if (groupModal?.group?.id === group.id) closeGroupModal();
      if (selectedView.type === 'group' && selectedView.id === group.id) {
        setSelectedView({ type: 'home', id: group.pharmacyId });
      } else if (selectedView.type === 'orgGroup' && selectedView.id === group.id) {
        setSelectedView({ type: 'orgHome', id: group.organizationId ?? (organizations[0]?.id ?? 'orgHome') });
      }
    } catch (err) {
      console.error('Failed to delete group:', err);
      setError('Failed to delete group. Please try again.');
    }
  }, [closeGroupModal, groupModal, organizations, selectedView]);

  const handlePharmacyProfileSaved = useCallback((updatedPharmacy: HubPharmacy) => {
    setHubContext((prev) =>
      prev
        ? {
            ...prev,
            pharmacies: prev.pharmacies.map((pharmacy) => (pharmacy.id === updatedPharmacy.id ? updatedPharmacy : pharmacy)),
          }
        : prev,
    );
  }, []);

  const handleOrganizationProfileSaved = useCallback((updatedOrg: HubOrganization) => {
    setHubContext((prev) =>
      prev
        ? {
            ...prev,
            organizations: prev.organizations.map((org) => (org.id === updatedOrg.id ? updatedOrg : org)),
          }
        : prev,
    );
  }, []);

  useEffect(() => {
    if (loading || !recoveryFocus.current) return;
    const { query, trigger } = recoveryFocus.current;
    recoveryFocus.current = null;
    // The focused retry control may have unmounted or blurred when disabled.
    // Do not take focus back once the user has moved it somewhere else.
    if (query !== searchParams.toString() || (document.activeElement !== document.body && document.activeElement !== trigger)) return;
    const target = contextReadFailure === 'denied'
      ? accessHeading.current
      : contextReadFailure === 'unavailable'
        ? retryControl.current
        : readyMain.current?.querySelector<HTMLElement>('h1') ?? readyMain.current;
    target?.focus({ preventScroll: true });
  }, [contextReadFailure, loading, searchParams]);

  if (contextReadFailure) {
    const denied = contextReadFailure === 'denied';
    return (
      <Box sx={{ width: '100%', maxWidth: 640, mx: 'auto', px: { xs: 1, sm: 2 }, pt: { xs: 2, md: 4 } }}>
        <Alert severity={denied ? 'warning' : 'error'} variant="outlined" sx={{ alignItems: 'flex-start' }}>
          <AlertTitle component="h1" tabIndex={-1} ref={accessHeading}>{denied ? 'Hub access unavailable' : 'Hubs couldn’t load'}</AlertTitle>
          <Typography variant="body2">
            {denied ? 'You no longer have access to this hub. If you think this is a mistake, contact the pharmacy’s owner or admin.' : 'Retry to open the same hub without losing your place.'}
          </Typography>
          {!denied && (
            <Button
              variant="contained"
              color="primary"
              size="small"
              disabled={loading}
              ref={retryControl}
              onClick={(event) => {
                recoveryFocus.current = { query: searchParams.toString(), trigger: event.currentTarget };
                setLoading(true);
                setContextReadAttempt((attempt) => attempt + 1);
              }}
              sx={{ mt: 1.5, minHeight: 44 }}
            >
              {loading ? 'Loading hubs…' : 'Retry loading hubs'}
            </Button>
          )}
        </Alert>
      </Box>
    );
  }

  if (loading) return <RouteLoadingState label="Loading hubs…" />;

  if (error) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        width: '100%',
        minHeight: '100%',
        bgcolor: 'transparent',
        fontFamily: 'Inter',
        gap: { xs: 0, lg: 3 },
        alignItems: 'stretch',
      }}
    >
      <InternalSidebar
        isOpen={isInternalSidebarOpen}
        toggleSidebar={() => setIsInternalSidebarOpen(!isInternalSidebarOpen)}
        mobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
        chemisttaskerHubs={chemisttaskerHubs}
        pharmacies={pharmacies}
        selectedPharmacyId={selectedPharmacyId}
        onPharmacyChange={handlePharmacyChange}
        communityGroups={filteredCommunityGroups}
        organizationGroups={filteredOrganizationGroups}
        selectedViewId={selectedView.id}
        selectedViewType={selectedView.type}
        onSelectView={handleSelectView}
        canCreateCommunityGroup={canCreateCommunityGroup}
        canCreateOrganizationGroup={canCreateOrganizationGroup}
        onRequestCreateCommunityGroup={openCommunityGroupModal}
        onRequestCreateOrganizationGroup={openOrganizationGroupModal}
        activeOrganization={selectedOrganization}
        memberCounts={memberCounts}
      />

      <Box
        component="main"
        ref={readyMain}
        tabIndex={-1}
        aria-label={selectedViewLabel}
        sx={{
          flexGrow: 1,
          minWidth: 0,
          overflowY: 'auto',
          px: { xs: 0, md: 3 },
          py: { xs: 1, md: 3 },
          transition: 'all 300ms ease-in-out',
          bgcolor: 'transparent',
          display: 'flex',
          flexDirection: 'column',
          gap: { xs: 1.5, md: 3 },
        }}
      >
        {isMobile && hasHubNavigation && (
          <Button
            variant="outlined"
            startIcon={<TuneIcon />}
            onClick={() => setIsMobileSidebarOpen(true)}
            aria-label={`Hubs and groups. Showing ${selectedViewLabel}`}
            aria-expanded={isMobileSidebarOpen}
            sx={{ alignSelf: 'flex-start', minHeight: 44 }}
          >
            Hubs and groups
          </Button>
        )}

        {selectedView.type === 'home' && currentPharmacyDetails ? (
          <HomePageContent
            details={currentPharmacyDetails}
            onOpenSettings={canManagePharmacyProfile ? openPharmacyProfileModal : undefined}
            canCreatePost={canPharmacyPost}
            scope={{ type: 'pharmacy', id: currentPharmacyDetails.id }}
            membersLoader={pharmacyMembersLoader}
            onMemberCount={rememberCount(`pharmacy:${currentPharmacyDetails.id}`)}
            targetPostId={resolvedTargetPostId}
            onTargetPostHandled={clearDeepLinkParams}
          />
        ) : selectedView.type === 'orgHome' && currentOrganizationDetails ? (
          <OrgHomePageContent
            details={currentOrganizationDetails}
            onOpenSettings={showOrgSettings ? openOrganizationProfileModal : undefined}
            canCreatePost={currentOrganizationDetails.canCreatePost}
            scope={{ type: 'organization', id: currentOrganizationDetails.id }}
            membersLoader={organizationMembersLoader}
            onMemberCount={rememberCount(`org:${currentOrganizationDetails.id}`)}
            targetPostId={resolvedTargetPostId}
            onTargetPostHandled={clearDeepLinkParams}
          />
        ) : selectedView.type === 'group' ? (
          <GroupContent
            pharmacy={selectedPharmacy}
            group={filteredCommunityGroups.find((g) => g.id === selectedView.id)}
            scope={{ type: 'group', id: selectedView.id as number }}
            onEditGroup={handleRequestEditGroup}
            onDeleteGroup={handleDeleteGroup}
            targetPostId={resolvedTargetPostId}
            onTargetPostHandled={clearDeepLinkParams}
          />
        ) : selectedView.type === 'orgGroup' ? (
          <OrgGroupContent
            group={selectedOrganizationGroup}
            scope={{ type: 'group', id: selectedView.id as number }}
            onEditGroup={handleRequestEditGroup}
            onDeleteGroup={handleDeleteGroup}
            targetPostId={resolvedTargetPostId}
            onTargetPostHandled={clearDeepLinkParams}
          />
        ) : selectedView.type === 'platformHome' && selectedChemistTaskerHub ? (
          <ChemistTaskerHubContent
            hub={selectedChemistTaskerHub as HubChemistTaskerHub}
            scope={{ type: 'platform', id: selectedChemistTaskerHub.key }}
            targetPostId={resolvedTargetPostId}
            onTargetPostHandled={clearDeepLinkParams}
          />
        ) : (
          <Typography variant="h6" color="text.secondary" sx={{ textAlign: 'center', mt: 4 }}>
            Please select a ChemistTasker hub, pharmacy, organization, or group from the sidebar.
          </Typography>
        )}
      </Box>

      {groupModal && (
        <CreateGroupModal
          title={groupModal.title}
          scope={groupModal.scope}
          mode={groupModal.mode}
          onClose={closeGroupModal}
          onSubmit={(values) => {
            if (groupModal.mode === 'edit' && groupModal.group) {
              void handleEditGroupSubmit(groupModal.group, values);
            } else {
              void handleCreateGroupSubmit(values, groupModal.scope);
            }
          }}
          pharmacies={pharmacies}
          initialGroup={groupModal.group}
          currentUserId={user?.id ?? null}
        />
      )}

      {pharmacyProfileModalOpen && selectedPharmacy && (
        <PharmacyProfileModal
          open={pharmacyProfileModalOpen}
          pharmacy={selectedPharmacy}
          onClose={closePharmacyProfileModal}
          onSaved={handlePharmacyProfileSaved}
        />
      )}

      {organizationProfileModalOpen && selectedOrganization && (
        <OrganizationProfileModal
          open={organizationProfileModalOpen}
          organization={selectedOrganization}
          onClose={closeOrganizationProfileModal}
          onSaved={handleOrganizationProfileSaved}
        />
      )}
    </Box>
  );
}
