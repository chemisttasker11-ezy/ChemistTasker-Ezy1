import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  HelperText,
  IconButton,
  Menu,
  Modal,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ContentState } from '@/components/ui';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  deleteOrganizationMembership,
  fetchAccessibleOrganizationPharmacies,
  canDelegateOrganizationAdminLevel,
  canDelegateOrganizationRole,
  canManageOrganizationMember,
  getOrganizationMemberships,
  getOrganizationRoleDefinitions,
  inviteOrgUser,
  updateOrganizationMembership,
} from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { orgCapabilities } from '@/roles/shared/dashboard/ManagerHome';
import { surfaceTokens } from '@/roles/shared/pharmacies/types';
import { colors, themed } from '@/constants/tokens';

type RoleDefinition = {
  key: string;
  label: string;
  description?: string;
  default_admin_level: string;
  allowed_admin_levels: string[];
  requires_job_title: boolean;
  requires_region: boolean;
  requires_pharmacies: boolean;
  capabilities?: string[];
};

type AdminLevelDefinition = {
  key: string;
  label: string;
  description?: string;
  capabilities?: string[];
};

type PharmacyOption = {
  id: number;
  name: string;
};

type OrganizationMember = {
  id: number;
  role: string;
  role_label?: string;
  admin_level: string;
  admin_level_label?: string;
  job_title?: string | null;
  region?: string | null;
  user?: {
    id?: number;
    email?: string;
    name?: string;
    first_name?: string;
    last_name?: string;
  } | null;
  pharmacies?: PharmacyOption[];
};

type MemberForm = {
  id: number;
  role: string;
  admin_level: string;
  job_title: string;
  region: string;
  pharmacy_ids: number[];
};

const ORG_ROLES = ['ORG_ADMIN', 'ORG_OWNER', 'ORG_STAFF', 'CHIEF_ADMIN', 'REGION_ADMIN', 'ORGANIZATION'];

const normalizeList = (value: any) =>
  Array.isArray(value?.results) ? value.results : Array.isArray(value) ? value : [];

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/(^|\s)\S/g, (match) => match.toUpperCase());

const memberName = (member: OrganizationMember) => {
  const firstLast = [member.user?.first_name, member.user?.last_name].filter(Boolean).join(' ');
  return member.user?.name || firstLast || member.user?.email || 'Organization member';
};

export default function OrganizationInviteScreen() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [metadataAttempt, setMetadataAttempt] = useState(0);
  const [metadataReadyFor, setMetadataReadyFor] = useState<string | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingMember, setSavingMember] = useState(false);
  const [deletingMember, setDeletingMember] = useState(false);
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinition[]>([]);
  const [adminLevelMap, setAdminLevelMap] = useState<Record<string, AdminLevelDefinition>>({});
  const [pharmacies, setPharmacies] = useState<PharmacyOption[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [email, setEmail] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedAdminLevel, setSelectedAdminLevel] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [region, setRegion] = useState('');
  const [selectedPharmacyIds, setSelectedPharmacyIds] = useState<number[]>([]);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(true);
  const [memberSearch, setMemberSearch] = useState('');
  const [editForm, setEditForm] = useState<MemberForm | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrganizationMember | null>(null);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');

  const orgMembership = useMemo(() => {
    const memberships = Array.isArray((user as any)?.memberships) ? (user as any).memberships : [];
    return memberships.find((membership: any) => {
      const role = String(membership?.role || '').toUpperCase();
      return Number.isFinite(Number(membership?.organization_id ?? membership?.organizationId)) && ORG_ROLES.includes(role);
    }) ?? null;
  }, [user]);

  const orgId = orgMembership?.organization_id ?? orgMembership?.organizationId ?? null;
  const isRegionAdmin = orgMembership?.role === 'REGION_ADMIN';
  // Chief and region admins cannot delegate above their own role or admin level; only region admins are
  // limited to their assigned pharmacies (chief admins are organisation-wide).
  const isScopedAdmin = isRegionAdmin || orgMembership?.role === 'CHIEF_ADMIN';
  const inviterCapabilities = useMemo(
    () => new Set<string>(Array.isArray(orgMembership?.capabilities) ? orgMembership.capabilities : []),
    [orgMembership]
  );
  const canInvite = orgCapabilities(user).invite;
  const metadataScope = JSON.stringify([orgId, user?.id, orgMembership?.role, orgMembership?.region]);
  const metadataReady = !loading && metadataReadyFor === metadataScope;

  const eligibleRoles = useMemo(
    () =>
      roleDefinitions.filter((definition) => {
        if (!canDelegateOrganizationRole(orgMembership?.role, definition.key)) return false;
        if (definition.key === 'ORG_ADMIN') return inviterCapabilities.has('claim_pharmacy');
        return true;
      }),
    [inviterCapabilities, orgMembership?.role, roleDefinitions]
  );

  const canManageMember = (member: OrganizationMember) =>
    (orgMembership?.role === 'CHIEF_ADMIN' && member.user?.id === user?.id) ||
    canManageOrganizationMember(orgMembership, member, adminLevelMap);

  const availablePharmacies = useMemo(
    () => isRegionAdmin
      ? pharmacies.filter((pharmacy) => orgMembership?.pharmacies?.some((assigned: PharmacyOption) => assigned.id === pharmacy.id))
      : pharmacies,
    [isRegionAdmin, orgMembership?.pharmacies, pharmacies]
  );

  const selectedRoleDefinition = useMemo(
    () => eligibleRoles.find((definition) => definition.key === selectedRole) ?? null,
    [eligibleRoles, selectedRole]
  );

  const selectedAdminDefinition = selectedAdminLevel ? adminLevelMap[selectedAdminLevel] ?? null : null;

  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) =>
      [
        memberName(member),
        member.user?.email,
        member.role_label,
        member.admin_level_label,
        member.job_title,
        member.region,
      ].some((value) => value && value.toLowerCase().includes(query))
    );
  }, [memberSearch, members]);

  const loadMembers = useCallback(async () => {
    if (!orgId) return;
    setMembersLoading(true);
    try {
      const response = await getOrganizationMemberships({ organization: orgId, limit: 200 });
      setMembers(normalizeList(response));
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Unable to load organization members.');
    } finally {
      setMembersLoading(false);
    }
  }, [orgId]);

  const loadMetadata = useCallback(async (isCurrent: () => boolean) => {
    if (!orgId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setMetadataReadyFor(null);
    try {
      const [roleResponse, pharmaciesResponse] = await Promise.all([
        getOrganizationRoleDefinitions(),
        fetchAccessibleOrganizationPharmacies(orgId),
      ]);
      if (!isCurrent()) return;
      const adminLevels: AdminLevelDefinition[] = (roleResponse as any)?.admin_levels ?? [];
      const roles: RoleDefinition[] = (roleResponse as any)?.roles ?? [];
      const levelMap = adminLevels.reduce<Record<string, AdminLevelDefinition>>((acc, level) => {
        acc[level.key] = level;
        return acc;
      }, {});
      const pharmacyList = (Array.isArray(pharmaciesResponse) ? pharmaciesResponse : []).map((item: any) => ({
        id: Number(item.id),
        name: item.name || `Pharmacy #${item.id}`,
      }));

      setRoleDefinitions(roles);
      setAdminLevelMap(levelMap);
      setPharmacies(pharmacyList);
      if (roles.length) {
        setSelectedRole((value) => value || (isScopedAdmin ? orgMembership?.role ?? roles[0].key : roles[0].key));
      }
      if (isRegionAdmin) setRegion(orgMembership?.region ?? '');
      setMetadataReadyFor(metadataScope);
      await loadMembers();
    } catch {
      // Invitation options have their own read-only recovery below.
      if (isCurrent()) setMetadataReadyFor(null);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [loadMembers, orgId, isRegionAdmin, isScopedAdmin, orgMembership?.role, orgMembership?.region, metadataScope]);

  useEffect(() => {
    if (eligibleRoles.length && !eligibleRoles.some((role) => role.key === selectedRole)) {
      setSelectedRole(eligibleRoles[0].key);
    }
  }, [eligibleRoles, selectedRole]);

  useEffect(() => {
    let active = true;
    void loadMetadata(() => active);
    return () => { active = false; };
  }, [loadMetadata, metadataAttempt]);

  useEffect(() => {
    if (!selectedRoleDefinition) return;
    const allowedLevels = selectedRoleDefinition.allowed_admin_levels.filter((level) =>
      !isScopedAdmin || canDelegateOrganizationAdminLevel(orgMembership?.admin_level, level, adminLevelMap)
    );
    if (!allowedLevels.includes(selectedAdminLevel)) {
      setSelectedAdminLevel(allowedLevels[0] ?? '');
    }
    if (!selectedRoleDefinition.requires_job_title) setJobTitle('');
    if (!selectedRoleDefinition.requires_region) setRegion('');
    if (!selectedRoleDefinition.requires_pharmacies) setSelectedPharmacyIds([]);
  }, [selectedAdminLevel, selectedRoleDefinition, isScopedAdmin, orgMembership?.admin_level, adminLevelMap]);

  useEffect(() => {
    if (selectedRoleDefinition?.key === 'REGION_ADMIN' && selectedAdminLevel === 'ROSTER_MANAGER') {
      setWarning('Roster Managers can delegate Region Admin access within their assigned pharmacies and region.');
      return;
    }
    setWarning('');
  }, [selectedAdminLevel, selectedRoleDefinition?.key]);

  const togglePharmacy = (id: number, setter: (ids: number[]) => void, currentIds: number[]) => {
    const next = currentIds.includes(id)
      ? currentIds.filter((item) => item !== id)
      : [...currentIds, id];
    setter(next);
  };

  const validateInvite = () => {
    if (!selectedRoleDefinition) return 'Select an organization role.';
    if (!email.trim()) return 'Email is required.';
    if (!selectedAdminLevel) return 'Select an admin level.';
    if (isScopedAdmin && (
      !canDelegateOrganizationRole(orgMembership?.role, selectedRole) ||
      !canDelegateOrganizationAdminLevel(orgMembership?.admin_level, selectedAdminLevel, adminLevelMap) ||
      (isRegionAdmin && region.trim().toLowerCase() !== (orgMembership?.region ?? '').trim().toLowerCase()) ||
      (isRegionAdmin && !selectedPharmacyIds.length) ||
      selectedPharmacyIds.some((id) => !availablePharmacies.some((pharmacy) => pharmacy.id === id))
    )) return 'This invitation exceeds your delegation scope.';
    if (selectedRoleDefinition.requires_job_title && !jobTitle.trim()) return 'Job title is required for this role.';
    if (selectedRoleDefinition.requires_region && !region.trim()) return 'Region is required for this role.';
    if (selectedRoleDefinition.requires_pharmacies && selectedPharmacyIds.length === 0) {
      return 'Select at least one pharmacy for this role.';
    }
    return '';
  };

  const handleInvite = async () => {
    if (!canInvite || !metadataReady) return;
    const validation = validateInvite();
    if (validation) {
      setError(validation);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        email: email.trim().toLowerCase(),
        organization: orgId,
        role: selectedRole,
        admin_level: selectedAdminLevel,
      };
      if (selectedRoleDefinition?.requires_job_title) payload.job_title = jobTitle.trim();
      if (selectedRoleDefinition?.requires_region) payload.region = region.trim();
      if (selectedRoleDefinition?.requires_pharmacies) payload.pharmacies = selectedPharmacyIds;
      await inviteOrgUser(payload);
      setToast('Invitation sent successfully.');
      setEmail('');
      setJobTitle('');
      setRegion(isRegionAdmin ? orgMembership?.region ?? '' : '');
      setSelectedPharmacyIds([]);
      await loadMembers();
    } catch (err: any) {
      const detail =
        err?.response?.data?.detail ||
        (typeof err?.response?.data === 'object' ? JSON.stringify(err.response.data) : null) ||
        err?.message;
      setError(detail || 'Failed to send invite.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (member: OrganizationMember) => {
    if (!canManageMember(member)) return;
    setEditForm({
      id: member.id,
      role: member.role,
      admin_level: member.admin_level,
      job_title: member.job_title ?? '',
      region: member.region ?? '',
      pharmacy_ids: (member.pharmacies ?? []).map((pharmacy) => pharmacy.id),
    });
  };

  const handleSaveMember = async () => {
    if (!editForm) return;
    const existing = members.find((member) => member.id === editForm.id);
    if (!existing || !canManageMember(existing)) {
      setError('This member is outside your delegation scope.');
      return;
    }
    if (isScopedAdmin && (
      !canDelegateOrganizationRole(orgMembership?.role, editForm.role) ||
      !canDelegateOrganizationAdminLevel(orgMembership?.admin_level, editForm.admin_level, adminLevelMap) ||
      (isRegionAdmin && editForm.region.trim().toLowerCase() !== (orgMembership?.region ?? '').trim().toLowerCase()) ||
      (isRegionAdmin && !editForm.pharmacy_ids.length) ||
      editForm.pharmacy_ids.some((id) => !availablePharmacies.some((pharmacy) => pharmacy.id === id))
    )) {
      setError('This update exceeds your delegation scope.');
      return;
    }
    const definition = roleDefinitions.find((role) => role.key === editForm.role);
    if (!definition) {
      setError('Invalid role selection.');
      return;
    }
    if (definition.requires_job_title && !editForm.job_title.trim()) {
      setError('Job title is required for this role.');
      return;
    }
    if (definition.requires_region && !editForm.region.trim()) {
      setError('Region is required for this role.');
      return;
    }
    if (definition.requires_pharmacies && editForm.pharmacy_ids.length === 0) {
      setError('Select at least one pharmacy.');
      return;
    }

    setSavingMember(true);
    setError('');
    try {
      await updateOrganizationMembership(editForm.id, {
        role: editForm.role,
        admin_level: editForm.admin_level,
        job_title: editForm.job_title.trim() || null,
        region: editForm.region.trim() || null,
        pharmacy_ids: editForm.pharmacy_ids,
      });
      setToast('Member updated.');
      setEditForm(null);
      await loadMembers();
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || 'Failed to update member.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteTarget) return;
    setDeletingMember(true);
    setError('');
    try {
      await deleteOrganizationMembership(deleteTarget.id);
      setToast('Member removed.');
      setDeleteTarget(null);
      await loadMembers();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to remove member.');
    } finally {
      setDeletingMember(false);
    }
  };

  const renderMember = ({ item }: { item: OrganizationMember }) => {
    const isSelf = item.user?.id != null && item.user.id === user?.id;
    const manageable = canManageMember(item);
    return (
      <Card style={styles.memberCard}>
        <Card.Content>
          <View style={styles.memberHeader}>
            <View style={{ flex: 1 }}>
              <Text variant="titleSmall" style={styles.memberName}>
                {memberName(item)}
              </Text>
              {item.user?.email ? <Text style={styles.memberEmail}>{item.user.email}</Text> : null}
            </View>
            <View style={styles.memberActions}>
              <IconButton icon="pencil" size={20} onPress={() => openEdit(item)} disabled={!manageable} />
              <IconButton
                icon="delete"
                size={20}
                iconColor={surfaceTokens.error}
                disabled={isSelf || !manageable}
                onPress={() => setDeleteTarget(item)}
              />
            </View>
          </View>
          <View style={styles.chipRow}>
            <Chip compact style={styles.roleChip}>{item.role_label || titleCase(item.role)}</Chip>
            <Chip compact mode="outlined">{item.admin_level_label || titleCase(item.admin_level)}</Chip>
          </View>
          {[item.job_title, item.region].filter(Boolean).length ? (
            <Text style={styles.memberMeta}>{[item.job_title, item.region].filter(Boolean).join(' | ')}</Text>
          ) : null}
          {(item.pharmacies ?? []).length > 0 ? (
            <View style={styles.pharmacyChipRow}>
              {(item.pharmacies ?? []).map((pharmacy) => (
                <Chip key={pharmacy.id} compact mode="outlined" style={styles.pharmacyChip}>
                  {pharmacy.name}
                </Chip>
              ))}
            </View>
          ) : null}
        </Card.Content>
      </Card>
    );
  };

  if (!orgId) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>No organization membership found for this account.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <FlatList
        data={filteredMembers}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderMember}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.headerStack}>
            <View style={styles.header}>
              <View style={styles.headerIcon}>
                <IconButton icon="account-plus" size={28} iconColor="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headlineSmall" style={styles.title}>Invite Staff</Text>
                <Text style={styles.subtitle}>Manage organization roles, permissions, and pharmacy access.</Text>
              </View>
            </View>

            {!canInvite ? (
              <Card style={styles.warningCard}>
                <Card.Content>
                  <Text style={styles.warningText}>
                    You do not currently have permission to send invitations. Contact an organization admin for access.
                  </Text>
                </Card.Content>
              </Card>
            ) : null}
            {warning ? <HelperText type="info">{warning}</HelperText> : null}
            {error ? <HelperText type="error">{error}</HelperText> : null}

            {canInvite ? <Card style={styles.card}>
              <TouchableOpacity style={styles.cardTitleRow} onPress={() => setFormOpen((open) => !open)}>
                <Text variant="titleMedium" style={styles.cardTitle}>Invite Organization Member</Text>
                <IconButton icon={formOpen ? 'chevron-up' : 'chevron-down'} size={22} />
              </TouchableOpacity>
              {formOpen ? (
                <Card.Content style={styles.formContent}>
                  {loading ? (
                    <ActivityIndicator />
                  ) : !metadataReady ? (
                    <ContentState
                      kind="error"
                      title="Couldn't load invitation options"
                      description="No invitation was sent by this check. Retry to load the current roles and pharmacies."
                      actionLabel="Retry invitation options"
                      onAction={() => {
                        setLoading(true);
                        setMetadataAttempt((value) => value + 1);
                      }}
                    />
                  ) : (
                    <>
                      <TextInput
                        label="Email"
                        value={email}
                        onChangeText={setEmail}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        mode="outlined"
                        style={styles.input}
                      />

                      <Menu
                        visible={roleMenuOpen}
                        onDismiss={() => setRoleMenuOpen(false)}
                        anchor={
                          <Button mode="outlined" onPress={() => setRoleMenuOpen(true)} style={styles.selectorButton}>
                            {selectedRoleDefinition?.label || 'Select role'}
                          </Button>
                        }
                      >
                        {eligibleRoles.map((role) => (
                          <Menu.Item
                            key={role.key}
                            title={role.label}
                            onPress={() => {
                              setSelectedRole(role.key);
                              setRoleMenuOpen(false);
                            }}
                          />
                        ))}
                      </Menu>
                      {selectedRoleDefinition?.description ? (
                        <Text style={styles.helpText}>{selectedRoleDefinition.description}</Text>
                      ) : null}

                      <Menu
                        visible={adminMenuOpen}
                        onDismiss={() => setAdminMenuOpen(false)}
                        anchor={
                          <Button mode="outlined" onPress={() => setAdminMenuOpen(true)} style={styles.selectorButton}>
                            {selectedAdminDefinition?.label || 'Select admin level'}
                          </Button>
                        }
                      >
                        {(selectedRoleDefinition?.allowed_admin_levels ?? []).filter((levelKey) =>
                          !isScopedAdmin || canDelegateOrganizationAdminLevel(orgMembership?.admin_level, levelKey, adminLevelMap)
                        ).map((levelKey) => (
                          <Menu.Item
                            key={levelKey}
                            title={adminLevelMap[levelKey]?.label || titleCase(levelKey)}
                            onPress={() => {
                              setSelectedAdminLevel(levelKey);
                              setAdminMenuOpen(false);
                            }}
                          />
                        ))}
                      </Menu>
                      {selectedAdminDefinition?.description ? (
                        <Text style={styles.helpText}>{selectedAdminDefinition.description}</Text>
                      ) : null}

                      {selectedRoleDefinition?.requires_job_title ? (
                        <TextInput label="Job Title" value={jobTitle} onChangeText={setJobTitle} mode="outlined" style={styles.input} />
                      ) : null}
                      {selectedRoleDefinition?.requires_region ? (
                        <TextInput label="Region" value={region} onChangeText={setRegion} disabled={isRegionAdmin} mode="outlined" style={styles.input} />
                      ) : null}
                      {selectedRoleDefinition?.requires_pharmacies ? (
                        <View style={styles.pharmacyPicker}>
                          <Text style={styles.sectionLabel}>Pharmacies</Text>
                          {availablePharmacies.map((pharmacy) => (
                            <Checkbox.Item
                              key={pharmacy.id}
                              label={pharmacy.name}
                              status={selectedPharmacyIds.includes(pharmacy.id) ? 'checked' : 'unchecked'}
                              onPress={() => togglePharmacy(pharmacy.id, setSelectedPharmacyIds, selectedPharmacyIds)}
                              style={styles.checkboxItem}
                            />
                          ))}
                        </View>
                      ) : null}

                      <Button mode="contained" onPress={handleInvite} loading={submitting} disabled={!canInvite || submitting} style={styles.primaryButton}>
                        Send Invite
                      </Button>
                    </>
                  )}
                </Card.Content>
              ) : null}
            </Card> : null}

            <View style={styles.memberListHeader}>
              <Text variant="titleMedium" style={styles.cardTitle}>Organization Members</Text>
              <IconButton icon="refresh" onPress={loadMembers} disabled={membersLoading} />
            </View>
            <TextInput
              label="Search members"
              value={memberSearch}
              onChangeText={setMemberSearch}
              mode="outlined"
              left={<TextInput.Icon icon="filter" />}
              style={styles.input}
            />
            {membersLoading ? <ActivityIndicator style={{ marginVertical: 16 }} /> : null}
          </View>
        }
        ListEmptyComponent={
          !membersLoading ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>No organization members found.</Text>
            </View>
          ) : undefined
        }
      />

      <Portal>
        <Modal visible={!!editForm} onDismiss={() => !savingMember && setEditForm(null)} contentContainerStyle={styles.modal}>
          <ScrollView>
            <Text variant="titleLarge" style={styles.modalTitle}>Edit Organization Member</Text>
            {editForm ? (
              <>
                <Text style={styles.sectionLabel}>Role</Text>
                <View style={styles.optionGrid}>
                  {roleDefinitions.filter((role) =>
                    eligibleRoles.some((eligible) => eligible.key === role.key)
                  ).map((role) => (
                    <Chip
                      key={role.key}
                      selected={editForm.role === role.key}
                      onPress={() => {
                        const nextDefinition = roleDefinitions.find((item) => item.key === role.key);
                        setEditForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                role: role.key,
                                admin_level: nextDefinition?.allowed_admin_levels.includes(prev.admin_level)
                                  ? prev.admin_level
                                  : nextDefinition?.default_admin_level || prev.admin_level,
                                job_title: nextDefinition?.requires_job_title ? prev.job_title : '',
                                region: nextDefinition?.requires_region ? prev.region : '',
                                pharmacy_ids: nextDefinition?.requires_pharmacies ? prev.pharmacy_ids : [],
                              }
                            : prev
                        );
                      }}
                      style={editForm.role === role.key ? styles.selectedChip : undefined}
                    >
                      {role.label}
                    </Chip>
                  ))}
                </View>

                <Text style={styles.sectionLabel}>Admin Level</Text>
                <View style={styles.optionGrid}>
                  {(roleDefinitions.find((role) => role.key === editForm.role)?.allowed_admin_levels ?? []).filter((levelKey) =>
                    !isScopedAdmin || canDelegateOrganizationAdminLevel(orgMembership?.admin_level, levelKey, adminLevelMap)
                  ).map((levelKey) => (
                    <Chip
                      key={levelKey}
                      selected={editForm.admin_level === levelKey}
                      onPress={() => setEditForm((prev) => (prev ? { ...prev, admin_level: levelKey } : prev))}
                      style={editForm.admin_level === levelKey ? styles.selectedChip : undefined}
                    >
                      {adminLevelMap[levelKey]?.label || titleCase(levelKey)}
                    </Chip>
                  ))}
                </View>

                {roleDefinitions.find((role) => role.key === editForm.role)?.requires_job_title ? (
                  <TextInput
                    label="Job Title"
                    value={editForm.job_title}
                    onChangeText={(value) => setEditForm((prev) => (prev ? { ...prev, job_title: value } : prev))}
                    mode="outlined"
                    style={styles.input}
                  />
                ) : null}
                {roleDefinitions.find((role) => role.key === editForm.role)?.requires_region ? (
                  <TextInput
                    label="Region"
                    value={editForm.region}
                    onChangeText={(value) => setEditForm((prev) => (prev ? { ...prev, region: value } : prev))}
                    disabled={isRegionAdmin}
                    mode="outlined"
                    style={styles.input}
                  />
                ) : null}
                {roleDefinitions.find((role) => role.key === editForm.role)?.requires_pharmacies ? (
                  <View style={styles.pharmacyPicker}>
                    <Text style={styles.sectionLabel}>Pharmacies</Text>
                    {availablePharmacies.map((pharmacy) => (
                      <Checkbox.Item
                        key={pharmacy.id}
                        label={pharmacy.name}
                        status={editForm.pharmacy_ids.includes(pharmacy.id) ? 'checked' : 'unchecked'}
                        onPress={() =>
                          setEditForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  pharmacy_ids: prev.pharmacy_ids.includes(pharmacy.id)
                                    ? prev.pharmacy_ids.filter((id) => id !== pharmacy.id)
                                    : [...prev.pharmacy_ids, pharmacy.id],
                                }
                              : prev
                          )
                        }
                        style={styles.checkboxItem}
                      />
                    ))}
                  </View>
                ) : null}
                <View style={styles.modalActions}>
                  <Button mode="outlined" onPress={() => setEditForm(null)} disabled={savingMember}>Cancel</Button>
                  <Button mode="contained" onPress={handleSaveMember} loading={savingMember} disabled={savingMember}>Save</Button>
                </View>
              </>
            ) : null}
          </ScrollView>
        </Modal>

        <Modal visible={!!deleteTarget} onDismiss={() => !deletingMember && setDeleteTarget(null)} contentContainerStyle={styles.modal}>
          <Text variant="titleLarge" style={styles.modalTitle}>Remove Organization Member</Text>
          <Text>
            {deleteTarget ? `Remove ${memberName(deleteTarget)} from the organization?` : 'Remove this member from the organization?'}
          </Text>
          <View style={styles.modalActions}>
            <Button mode="outlined" onPress={() => setDeleteTarget(null)} disabled={deletingMember}>Cancel</Button>
            <Button mode="contained" buttonColor={surfaceTokens.error} onPress={handleDeleteMember} loading={deletingMember} disabled={deletingMember}>
              Remove
            </Button>
          </View>
        </Modal>
      </Portal>

      <Snackbar visible={!!toast} onDismiss={() => setToast('')} duration={3000}>
        {toast}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 16, paddingBottom: 40 },
  headerStack: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  headerIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.textStrong, fontWeight: '800' },
  subtitle: { color: colors.textSubtle, marginTop: 3, lineHeight: 19 },
  warningCard: { backgroundColor: themed('#FFFBEB', colors.status.amber.bg), borderColor: themed('#FDE68A', colors.border), borderWidth: 1 },
  warningText: { color: themed('#92400E', colors.status.amber.fg) },
  card: { borderRadius: 16, backgroundColor: colors.surfaceBg, overflow: 'hidden' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16 },
  cardTitle: { color: colors.textStrong, fontWeight: '700' },
  formContent: { gap: 10, paddingTop: 0 },
  input: { backgroundColor: colors.surfaceBg },
  selectorButton: { alignSelf: 'stretch', borderColor: themed('#D1D5DB', colors.border) },
  helpText: { color: colors.textSubtle, fontSize: 12, lineHeight: 18 },
  sectionLabel: { color: themed('#374151', colors.textSecondary), fontWeight: '700', marginBottom: 8, marginTop: 4 },
  pharmacyPicker: { gap: 4 },
  checkboxItem: { paddingHorizontal: 0, backgroundColor: colors.surfaceBg },
  primaryButton: { marginTop: 6, backgroundColor: colors.accent },
  memberListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  memberCard: { marginTop: 12, borderRadius: 14, backgroundColor: colors.surfaceBg },
  memberHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  memberName: { color: colors.textStrong, fontWeight: '700' },
  memberEmail: { color: colors.textSubtle, marginTop: 2, fontSize: 12 },
  memberActions: { flexDirection: 'row', alignItems: 'center' },
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 },
  roleChip: { backgroundColor: colors.accentSoftBg },
  memberMeta: { color: colors.textSubtle, marginTop: 8 },
  pharmacyChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  pharmacyChip: { backgroundColor: colors.surfaceMuted },
  emptyState: { padding: 24, alignItems: 'center' },
  emptyText: { color: colors.textSubtle, textAlign: 'center' },
  modal: { backgroundColor: colors.surfaceBg, margin: 20, padding: 20, borderRadius: 14, maxHeight: '86%' },
  modalTitle: { color: colors.textStrong, fontWeight: '800', marginBottom: 16 },
  optionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  selectedChip: { backgroundColor: colors.accentSoftBg },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
});
