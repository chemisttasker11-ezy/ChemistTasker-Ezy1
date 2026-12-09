import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import {
  getPharmacyById,
  fetchPharmacyAdminsService,
  updatePharmacy,
  type PharmacyDTO,
  type MembershipDTO,
  type PharmacyAdminDTO,
} from '@chemisttasker/shared-core';
import { fetchMembershipsForPharmacy } from './membershipApi';
import PharmacyDetailView from './PharmacyDetailView';

type Role = 'owner' | 'organization' | 'admin';
type Overview = { pharmacy: PharmacyDTO; memberships: MembershipDTO[]; admins: PharmacyAdminDTO[] };
type ReadState = 'loading' | 'ready' | 'retry' | 'unavailable' | 'sign-in';
const httpStatus = (error: unknown) => error && typeof error === 'object' && 'status' in error ? error.status : undefined;

export default function PharmacyDetailsScreen({ role }: { role: Role }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const pharmacyId = typeof id === 'string' && /^\d+$/.test(id) ? id : null;
  const back = () => router.replace(`/${role}/pharmacies`);
  const signIn = () => router.replace({ pathname: '/login',
    params: { returnTo: pharmacyId ? `/${role}/pharmacies/${pharmacyId}` : `/${role}/pharmacies` } });

  if (isLoading || (user && identityGeneration !== generation)) return <Loading role={role} />;
  if (!pharmacyId) return <Recovery role={role} state="unavailable" back={back} signIn={signIn} />;
  if (!user) return <Recovery role={role} state="sign-in" back={back} signIn={signIn} />;
  return <ScopedPharmacy key={JSON.stringify([generation, user.id, role, pharmacyId])}
    id={pharmacyId} generation={generation} role={role} back={back} signIn={signIn} />;
}

function ScopedPharmacy({ id, generation, role, back, signIn }: {
  id: string; generation: number; role: Role; back: () => void; signIn: () => void;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [state, setState] = useState<ReadState>('loading');
  const [autoPublishSaving, setAutoPublishSaving] = useState(false);
  const [autoPublishError, setAutoPublishError] = useState('');
  const alive = useRef(false);
  const pendingRead = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pendingRead.current?.abort();
      pendingRead.current = null;
    };
  }, []);
  const owns = useCallback(() => alive.current && getSessionGeneration() === generation, [generation]);

  const load = useCallback(async () => {
    if (!owns() || pendingRead.current) return;
    const request = new AbortController();
    pendingRead.current = request;
    const current = () => owns() && pendingRead.current === request && !request.signal.aborted;
    setData(null);
    setState('loading');
    setAutoPublishError('');
    try {
      // Authorise this pharmacy before reading the associated staff and delegation lists.
      const pharmacy = await getPharmacyById(id, request.signal);
      if (!current()) return;
      if (!pharmacy || String(pharmacy.id) !== id || typeof pharmacy.name !== 'string') {
        setState('retry');
        return;
      }
      const [memberships, admins] = await Promise.all([
        fetchMembershipsForPharmacy(id),
        fetchPharmacyAdminsService({ pharmacy: id }),
      ]);
      if (!current()) return;
      setData({ pharmacy: pharmacy as unknown as PharmacyDTO, memberships, admins: admins as PharmacyAdminDTO[] });
      setState('ready');
    } catch (error) {
      if (!current()) return;
      const status = httpStatus(error);
      setState(status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry');
    } finally {
      if (pendingRead.current === request) pendingRead.current = null;
    }
  }, [id, owns]);

  useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <Loading role={role} />;
  if (state !== 'ready' || !data) {
    return <Recovery role={role} state={state === 'ready' ? 'retry' : state} back={back} signIn={signIn} retry={load} />;
  }

  const { pharmacy, memberships, admins } = data;
  // Existing owner-only setting: preserve eligibility, endpoint and UI.
  const toggleAutoPublish = async (next: boolean) => {
    if (!owns()) return;
    setAutoPublishSaving(true);
    setAutoPublishError('');
    try {
      const updated = await updatePharmacy(String(pharmacy.id), { auto_publish_worker_requests: next });
      if (!owns()) return;
      if (updated && String(updated.id) === id) {
        setData(current => current && ({ ...current, pharmacy: updated as unknown as PharmacyDTO }));
      }
    } catch (error: any) {
      if (owns()) setAutoPublishError(error?.response?.data?.detail || error?.message || 'Failed to update publishing preference');
    } finally {
      if (owns()) setAutoPublishSaving(false);
    }
  };

  return <>
    {role === 'owner' && <OwnerHeading title={pharmacy.name || 'Pharmacy'} />}
    <PharmacyDetailView
      pharmacy={pharmacy}
      memberships={memberships}
      adminAssignments={admins}
      onMembershipsChanged={load}
      onAdminsChanged={load}
      autoPublishWorkerRequests={role === 'owner' ? Boolean((pharmacy as PharmacyDTO & { auto_publish_worker_requests?: boolean }).auto_publish_worker_requests) : undefined}
      onToggleAutoPublishWorkerRequests={role === 'owner' && pharmacy.can_edit !== false ? toggleAutoPublish : undefined}
      autoPublishSaving={autoPublishSaving}
      autoPublishError={autoPublishError}
    />
  </>;
}

function Loading({ role }: { role: Role }) {
  return <View style={styles.loading}>
    {role === 'owner' && <OwnerHeading title="Loading.." />}
    <ActivityIndicator size="large" />
  </View>;
}

function Recovery({ role, state, back, signIn, retry }: {
  role: Role; state: Exclude<ReadState, 'ready' | 'loading'>; back: () => void; signIn: () => void; retry?: () => void;
}) {
  const recoverable = state === 'retry';
  const signedOut = state === 'sign-in';
  return <ScrollView contentContainerStyle={styles.recovery}>
    {role === 'owner' && <OwnerHeading title="Pharmacy" />}
    <ContentState
      kind={recoverable ? 'error' : 'forbidden'}
      title={recoverable ? 'Could not load this pharmacy' : 'Pharmacy unavailable'}
      description={recoverable ? 'Try again to open this pharmacy.' : signedOut ? 'Sign in again to open this pharmacy.' : 'Choose a pharmacy you can access.'}
      actionLabel={recoverable ? 'Try again' : signedOut ? 'Sign in' : 'Back to pharmacies'}
      onAction={recoverable ? retry : signedOut ? signIn : back}
      secondaryAction={recoverable ? { label: 'Back to pharmacies', onAction: back } : undefined}
    />
  </ScrollView>;
}

function OwnerHeading({ title }: { title: string }) {
  const navigation = useNavigation();
  const fontSize = title.length > 30 ? 12 : title.length > 20 ? 14 : 16;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => <View style={styles.headerTitleContainer}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.headerTitle, { fontSize }]}>{title}</Text>
      </View>,
    });
  }, [navigation, title, fontSize]);
  return null;
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  recovery: { padding: 16, paddingBottom: 32 },
  headerTitleContainer: { flexShrink: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontWeight: '600', textAlign: 'center' },
});
