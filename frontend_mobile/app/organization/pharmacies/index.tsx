import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchPharmaciesService, hasOrganizationAccess, deletePharmacy, PharmacyDTO } from '@chemisttasker/shared-core';
import { fetchMembershipsForPharmacy } from '@/roles/shared/pharmacies/membershipApi';
import PharmaciesListView, { type StaffCount } from '@/roles/shared/pharmacies/PharmaciesListView';
import { Button, Snackbar } from 'react-native-paper';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';

type ListRequest = { inFlightCounts: Set<string>; pharmacyIds: Set<string> };

export default function OrganizationPharmaciesScreen() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || (user && identityGeneration !== generation)) {
    return <PharmaciesListView pharmacies={[]} staffCounts={{}} loading onOpenPharmacy={() => {}} />;
  }
  if (!hasOrganizationAccess(user) || !user) {
    return <ContentState kind="forbidden" title="Pharmacies aren’t available to this account" />;
  }

  // Permission inputs can change within the same signed-in account. Remount the list
  // before a previously authorised row can appear in the replacement scope.
  const scope = JSON.stringify([generation, user.id ?? user.username, user.role, user.memberships, user.admin_assignments]);
  return <ScopedOrganizationPharmacies key={scope} generation={generation} />;
}

function ScopedOrganizationPharmacies({ generation }: { generation: number }) {
  const router = useRouter();
  const focused = useRef(false);
  const requestRef = useRef<ListRequest | null>(null);
  const [pharmacies, setPharmacies] = useState<PharmacyDTO[]>([]);
  const [staffCounts, setStaffCounts] = useState<Record<string, StaffCount>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [snackbar, setSnackbar] = useState('');

  const ownsScope = useCallback(() => focused.current && generation === getSessionGeneration(), [generation]);
  const current = useCallback((request: ListRequest) => ownsScope() && requestRef.current === request, [ownsScope]);
  const loadCount = useCallback(async (request: ListRequest, id: string, beforeRecovery?: () => void) => {
    if (!current(request) || !request.pharmacyIds.has(id) || request.inFlightCounts.has(id)) return;
    request.inFlightCounts.add(id);
    if (beforeRecovery) setStaffCounts(previous => ({ ...previous, [id]: 'retrying' }));
    let count: StaffCount;
    try {
      const memberships = await fetchMembershipsForPharmacy(id);
      count = Array.isArray(memberships) ? memberships.length : 'unavailable';
    } catch {
      count = 'unavailable';
    } finally {
      request.inFlightCounts.delete(id);
    }
    if (current(request)) {
      if (typeof count === 'number') beforeRecovery?.();
      setStaffCounts(previous => ({ ...previous, [id]: count }));
    }
  }, [current]);

  const loadPharmacies = useCallback(async () => {
    if (!ownsScope()) return;
    const request: ListRequest = { inFlightCounts: new Set(), pharmacyIds: new Set() };
    requestRef.current = request;
    setLoading(true);
    setLoadError(false);
    setStaffCounts({});
    try {
      const data: unknown = await fetchPharmaciesService({});
      const list = Array.isArray(data) ? data :
        data && typeof data === 'object' && 'results' in data && Array.isArray(data.results) ? data.results : null;
      if (!current(request)) return;
      if (!list) throw new Error('Invalid pharmacy list');
      const rows: PharmacyDTO[] = list.map((item: PharmacyDTO & { pharmacy_id?: string; canEdit?: boolean }) => {
        const id = String(item.id ?? item.pharmacy_id ?? '');
        if (!id) throw new Error('Missing pharmacy ID');
        return { ...item, id, can_edit: item.can_edit ?? item.canEdit };
      });
      request.pharmacyIds = new Set(rows.map(row => row.id));
      setStaffCounts(Object.fromEntries(rows.map(row => [row.id, 'pending'])));
      setPharmacies(rows);
      setLoading(false);

      // Supplemental counts don't own the loading state or each other's visibility.
      for (let start = 0; start < rows.length && current(request); start += 5) {
        await Promise.all(rows.slice(start, start + 5).map(row => loadCount(request, row.id)));
      }
    } catch {
      if (current(request)) {
        setLoadError(true);
        setLoading(false);
        setSnackbar('Failed to load pharmacies');
      }
    }
  }, [ownsScope, current, loadCount]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    void loadPharmacies();
    return () => { focused.current = false; requestRef.current = null; };
  }, [loadPharmacies]));

  const handleDelete = (id: string) => {
    const request = requestRef.current;
    if (deletingId || !request || !current(request) || !request.pharmacyIds.has(id)) return;
    const pharmacy = pharmacies.find((item) => String(item.id) === id);
    Alert.alert(
      'Delete pharmacy?',
      'Deleting ' + (pharmacy?.name || 'this pharmacy') + ' may affect workforce and historical records. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete pharmacy', style: 'destructive',
          onPress: () => {
            if (!current(request)) return;
            setDeletingId(id);
            void deletePharmacy(id)
              .then(async () => {
                if (!ownsScope()) return;
                setSnackbar('Pharmacy deleted');
                await loadPharmacies();
              })
              .catch(() => { if (ownsScope()) setSnackbar('Pharmacy could not be deleted.'); })
              .finally(() => { if (generation === getSessionGeneration()) setDeletingId(null); });
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Button
        mode="outlined"
        icon="link-variant"
        onPress={() => router.push('/organization/pharmacies/claims')}
        contentStyle={{ minHeight: 44 }}
        style={{ marginHorizontal: 16, marginTop: 12, marginBottom: 8 }}
        labelStyle={{ marginHorizontal: 16 }}
        accessibilityLabel="Pharmacy claims"
        accessibilityHint="Claim a pharmacy or view requests"
      >
        Pharmacy claims
      </Button>
      {loadError && !loading ? (
        <ContentState kind="error" title="Unable to load pharmacies" description="Check your connection and retry." actionLabel="Try again" onAction={() => void loadPharmacies()} />
      ) : <PharmaciesListView
        pharmacies={pharmacies}
        staffCounts={staffCounts}
        onRetryStaffCount={(id, beforeRecovery) => {
          const request = requestRef.current;
          if (request && staffCounts[id] === 'unavailable') void loadCount(request, id, beforeRecovery);
        }}
        loading={loading}
        onOpenPharmacy={(id) => router.push(`/organization/pharmacies/${id}`)}
        onEditPharmacy={(p) => router.push(`/organization/pharmacies/${p.id}/edit`)}
        onDeletePharmacy={handleDelete}
        onAddPharmacy={() => router.push('/organization/pharmacies/add')}
      />}
      <Snackbar
        visible={!!snackbar}
        onDismiss={() => setSnackbar('')}
        duration={3000}
      >
        {snackbar}
      </Snackbar>
    </View>
  );
}
