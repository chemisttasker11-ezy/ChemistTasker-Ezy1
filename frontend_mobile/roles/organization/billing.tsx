import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getOrganizationDashboard, getOrganizationMembership } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import OwnerSubscriptionSeatsScreen from '../owner/subscription-seats';

type BillingSite =
  | { scope: string; pharmacyId: number }
  | { scope: string; error: string };

function positivePharmacyId(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** Select the same organization account through its authorized pharmacy context. */
export default function OrganizationBillingScreen() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ pharmacy_id?: string }>();
  const membership = getOrganizationMembership(user);
  const canManage = membership?.role === 'ORG_ADMIN';
  const organizationId = membership?.organization_id;
  const requestedPharmacyId = positivePharmacyId(params.pharmacy_id);
  const invalidSite = params.pharmacy_id !== undefined && requestedPharmacyId === undefined;
  const session = getSessionGeneration();
  const [retry, setRetry] = useState(0);
  const eligible = !isLoading && user?.id != null && canManage && !!organizationId && !invalidSite;
  const identity = JSON.stringify([user?.id, session, organizationId, requestedPharmacyId, retry, eligible]);
  // Returning to a prior selection still requires a fresh authorized response.
  const epoch = useRef({ identity, version: 0 });
  if (epoch.current.identity !== identity) epoch.current = { identity, version: epoch.current.version + 1 };
  const scope = JSON.stringify([identity, epoch.current.version]);
  const liveScope = useRef<string | null>(null);
  liveScope.current = eligible ? scope : null;
  const current = useCallback(() => liveScope.current === scope && getSessionGeneration() === session, [scope, session]);
  const [result, setResult] = useState<BillingSite | null>(null);
  const shown = eligible && result?.scope === scope ? result : null;
  const currentSite = useRef<BillingSite | null>(null);
  currentSite.current = shown;
  const currentChild = useCallback(() => current() && shown != null && currentSite.current === shown, [current, shown]);

  useEffect(() => {
    if (!eligible || !current()) return;
    let active = true;
    const live = () => active && current();
    getOrganizationDashboard(organizationId, { workspace: 'internal', ...(requestedPharmacyId ? { pharmacy_id: requestedPharmacyId } : {}) })
      .then(response => {
        if (!live()) return;
        const data = response as { selected_pharmacy?: { id?: unknown }; claimed_pharmacies?: { pharmacy_id?: unknown }[] } | null;
        const id = positivePharmacyId(data?.selected_pharmacy?.id ?? data?.claimed_pharmacies?.[0]?.pharmacy_id);
        if (id && (requestedPharmacyId === undefined || id === requestedPharmacyId)) setResult({ scope, pharmacyId: id });
        else setResult({ scope, error: requestedPharmacyId === undefined
          ? 'Connect an organization pharmacy before managing its subscription.'
          : 'This pharmacy is not available for your organization billing account.' });
      })
      .catch(() => { if (live()) setResult({ scope, error: 'Could not load your organization billing account. Try again.' }); });
    return () => { active = false; };
  }, [current, eligible, organizationId, requestedPharmacyId, scope]);

  return <View style={{ flex: 1 }}>
    <Button onPress={() => router.replace('/organization/profile' as any)}>Back to profile</Button>
    {isLoading ? <Text>Loading billing account...</Text>
      : !canManage ? <Text>Only an Organization Admin can manage the subscription.</Text>
      : invalidSite ? <Text accessibilityRole="alert">This pharmacy link is not valid. Open billing from your profile.</Text>
      : !organizationId ? <Text accessibilityRole="alert">Your organization billing account is unavailable.</Text>
      : !shown ? <Text>Loading billing account...</Text>
      : 'error' in shown ? <View><Text accessibilityRole="alert">{shown.error}</Text><Button onPress={() => setRetry(value => value + 1)}>Try again</Button></View>
      : <OwnerSubscriptionSeatsScreen key={scope} pharmacyId={shown.pharmacyId} isBillingScopeCurrent={currentChild}
          returnPath="/organization/profile?billing=1" />}
  </View>;
}
