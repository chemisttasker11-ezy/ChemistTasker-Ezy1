import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { MembershipDTO } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui/ContentState';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { fetchMembershipsForPharmacy, isLocumMembership } from './membershipApi';
import StaffManager from './StaffManager';
import LocumManager from './LocumManager';

type Role = 'admin' | 'organization' | 'owner';
type Kind = 'staff' | 'locum';
type Props = { pharmacyId?: string | string[]; kind: Kind; role: Role };
type ReadState =
  | { kind: 'loading' | 'retry' | 'unavailable' | 'sign-in' }
  | { kind: 'ready'; rows: MembershipDTO[] };

export default function PharmacyMembersRoute({ pharmacyId, kind, role }: Props) {
  const rawId = typeof pharmacyId === 'string' ? pharmacyId : pharmacyId?.[0];
  const id = rawId && /^[1-9]\d*$/.test(rawId) && Number.isSafeInteger(Number(rawId)) ? rawId : null;
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const pharmacies = `/${role}/pharmacies` as const;
  const back = () => router.replace(pharmacies);
  const signIn = () => router.replace({
    pathname: '/login',
    params: { returnTo: id ? `${pharmacies}/${id}/${kind === 'locum' ? 'locums' : 'staff'}` : pharmacies },
  });

  if (isLoading || (user && identityGeneration !== generation)) return <Loading kind={kind} />;
  if (!id) return <Recovery state="unavailable" back={back} signIn={signIn} />;
  if (!user) return <Recovery state="sign-in" back={back} signIn={signIn} />;

  return <ScopedPharmacyMembers key={JSON.stringify([generation, user.id, role, id, kind])}
    id={id} kind={kind} role={role} generation={generation} back={back} signIn={signIn} />;
}

function ScopedPharmacyMembers({ id, kind, role, generation, back, signIn }: {
  id: string; kind: Kind; role: Role; generation: number; back: () => void; signIn: () => void;
}) {
  const [read, setRead] = useState<ReadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const active = useRef(false);
  const pending = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; pending.current = null; };
  }, []);

  const load = useCallback(async () => {
    if (!active.current || pending.current || getSessionGeneration() !== generation) return;
    const request = Symbol();
    pending.current = request;
    const current = () => active.current && pending.current === request && getSessionGeneration() === generation;
    setRefreshing(true);
    // An existing Admin manager stays mounted through an in-scope refresh, including its action feedback.
    setRead(previous => role === 'admin' && previous.kind === 'ready' && previous.rows.length
      ? previous : { kind: 'loading' });
    try {
      const rows = await fetchMembershipsForPharmacy(id);
      if (current()) setRead(Array.isArray(rows) ? { kind: 'ready', rows } : { kind: 'retry' });
    } catch (error) {
      if (!current()) return;
      const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
      setRead({ kind: status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry' });
    } finally {
      if (current()) setRefreshing(false);
      if (pending.current === request) pending.current = null;
    }
  }, [generation, id, role]);

  useEffect(() => { void load(); }, [load]);

  if (read.kind === 'loading') return <Loading kind={kind} />;
  if (read.kind !== 'ready') return <Recovery state={read.kind} back={back} signIn={signIn} retry={load} />;

  // Keep the delegated admin manager and existing membership presentation unchanged.
  if (role === 'admin') return <StaffManager pharmacyId={id} memberships={read.rows} onMembershipsChanged={load} loading={refreshing} category={kind} />;

  const matching = read.rows.filter(row => isLocumMembership(row) === (kind === 'locum'));
  return (
    <View style={{ flex: 1 }}>
      {kind === 'locum'
        ? <LocumManager pharmacyId={id} memberships={matching} onMembershipsChanged={load} />
        : <StaffManager pharmacyId={id} memberships={matching} onMembershipsChanged={load} category="staff" />}
    </View>
  );
}

function Loading({ kind }: { kind: Kind }) {
  return <ContentState kind="loading" title={kind === 'locum' ? 'Loading locums' : 'Loading staff'} />;
}

function Recovery({ state, back, signIn, retry }: {
  state: 'retry' | 'unavailable' | 'sign-in'; back: () => void; signIn: () => void; retry?: () => void;
}) {
  const recoverable = state === 'retry';
  const signedOut = state === 'sign-in';
  return <ScrollView contentContainerStyle={{ padding: 16 }}>
    <ContentState
      kind={recoverable ? 'error' : 'forbidden'}
      title={recoverable ? 'Could not load this team' : signedOut ? 'Sign in to view this team' : 'Team unavailable'}
      description={recoverable ? 'Try again to see this pharmacy’s team.' : signedOut
        ? 'Sign in to see this pharmacy’s staff and locums.' : 'Choose a pharmacy you can access.'}
      actionLabel={recoverable ? 'Try again' : signedOut ? 'Sign in' : 'Back to pharmacies'}
      onAction={recoverable ? retry : signedOut ? signIn : back}
      secondaryAction={recoverable ? { label: 'Back to pharmacies', onAction: back } : undefined}
    />
  </ScrollView>;
}
