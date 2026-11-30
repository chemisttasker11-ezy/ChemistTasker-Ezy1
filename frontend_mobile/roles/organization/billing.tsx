import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getOrganizationDashboard, getOrganizationMembership } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import OwnerSubscriptionSeatsScreen from '../owner/subscription-seats';

/** Select the same organization account through its authorized pharmacy context. */
export default function OrganizationBillingScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ pharmacy_id?: string }>();
  const membership = getOrganizationMembership(user);
  const canManage = membership?.role === 'ORG_ADMIN';
  const organizationId = membership?.organization_id;
  const requested = Number(params.pharmacy_id);
  const requestedPharmacyId = Number.isInteger(requested) && requested > 0 ? requested : undefined;
  const [pharmacyId, setPharmacyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    const attempt = ++request.current, session = getSessionGeneration();
    const current = () => attempt === request.current && session === getSessionGeneration();
    if (!canManage || !organizationId) { setLoading(false); return; }
    setLoading(true); setError(''); setPharmacyId(null);
    getOrganizationDashboard(organizationId, { workspace: 'internal', ...(requestedPharmacyId ? { pharmacy_id: requestedPharmacyId } : {}) })
      .then((data: any) => {
        if (!current()) return;
        const id = data?.selected_pharmacy?.id ?? data?.claimed_pharmacies?.[0]?.pharmacy_id;
        if (id) setPharmacyId(Number(id));
        else setError('Connect an organization pharmacy before managing its subscription.');
      })
      .catch(() => { if (current()) setError('Could not load your organization billing account. Try again.'); })
      .finally(() => { if (current()) setLoading(false); });
    return () => { request.current++; };
  }, [organizationId, canManage, requestedPharmacyId, retry]);
  return <View style={{ flex: 1 }}>
    <Button onPress={() => router.replace('/organization/profile' as any)}>Back to profile</Button>
    {!canManage ? <Text>Only an Organization Admin can manage the subscription.</Text>
      : loading ? <Text>Loading billing account...</Text>
      : error ? <View><Text accessibilityRole="alert">{error}</Text><Button onPress={() => setRetry(retry + 1)}>Try again</Button></View>
      : pharmacyId ? <OwnerSubscriptionSeatsScreen key={pharmacyId} pharmacyId={pharmacyId} returnPath="/organization/profile?billing=1" /> : null}
  </View>;
}
