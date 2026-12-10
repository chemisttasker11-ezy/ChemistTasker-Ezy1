import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Chip, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { claimOnboarding, fetchAllPages, getPharmacyClaims } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { ContentState } from '@/components/ui/ContentState';
import { colors, space } from '@/constants/tokens';
import { getClaimableOrganizations, validatePharmacyClaimEmail, type ClaimableOrganization } from '@/roles/shared/pharmacies/organizationClaims';

type Claim = {
  id: number;
  status: string;
  status_display?: string;
  pharmacy?: { name?: string; email?: string };
  created_at?: string;
  responded_at?: string | null;
  response_message?: string | null;
};

type ClaimHistory =
  | { kind: 'loading' | 'unavailable' | 'forbidden'; organizationId: number }
  | { kind: 'ready'; organizationId: number; claims: Claim[] };

export default function OrganizationPharmacyClaimsScreen() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const organizations = React.useMemo(() => getClaimableOrganizations(user), [user]);
  if (isLoading || (user && identityGeneration !== generation)) {
    return <ContentState kind="loading" title="Checking organisation access…" />;
  }
  if (!user || organizations.length === 0) {
    return <ContentState kind="forbidden" title="Claim authority required" description="Only an authorised organisation administrator can claim a pharmacy." />;
  }
  const scope = JSON.stringify([generation, user.id ?? user.username, organizations]);
  return <ScopedPharmacyClaims key={scope} organizations={organizations} generation={generation} />;
}

function ScopedPharmacyClaims({ organizations, generation }: { organizations: ClaimableOrganization[]; generation: number }) {
  const [chosenOrganizationId, setChosenOrganizationId] = useState<number | null>(null);
  // Stable memoized selection avoids re-creating the load callback on every render.
  const organizationId = React.useMemo(() => (
    organizations.length === 1
      ? organizations[0].id
      : (organizations.some(item => item.id === chosenOrganizationId) ? chosenOrganizationId : null)
  ), [organizations, chosenOrganizationId]);
  const currentRequest = useRef(0);
  const submittingRef = useRef(false);
  const [history, setHistory] = useState<ClaimHistory | null>(null);
  const [email, setEmail] = useState('');
  const [expanded, setExpanded] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (organizationId == null || generation !== getSessionGeneration()) return;
    const request = ++currentRequest.current;
    const isCurrent = () => request === currentRequest.current && generation === getSessionGeneration();
    setHistory({ kind: 'loading', organizationId });
    try {
      const rows = await fetchAllPages(async (page) => {
        if (!isCurrent()) return null;
        const response: any = await getPharmacyClaims({ organization: organizationId, page });
        return page >= 50 && !Array.isArray(response) && response ? { ...response, next: null } : response;
      });
      // Defensive scope filtering; backend is still the authorization authority.
      const scoped = rows.filter((row: any) => {
        const value = row.organization;
        const id = typeof value === 'object' ? value?.id : value;
        return Number(id) === organizationId;
      }) as Claim[];
      if (isCurrent()) setHistory({ kind: 'ready', organizationId, claims: scoped });
    } catch (failure: unknown) {
      if (isCurrent()) {
        const status = (failure as { response?: { status?: number } } | null)?.response?.status;
        setHistory({ kind: status === 401 || status === 403 ? 'forbidden' : 'unavailable', organizationId });
      }
    }
  }, [organizationId, generation]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { currentRequest.current += 1; };
  }, [load]));

  const sendClaim = async (targetId: number, targetEmail: string) => {
    if (submittingRef.current || organizationId !== targetId) return;
    submittingRef.current = true;
    setSubmitting(true);
    setNotice(null);
    try {
      const result: any = await claimOnboarding({ pharmacy_email: targetEmail, organization_id: targetId });
      setEmail('');
      // The existing backend creates a new placeholder pharmacy and sends an
      // invitation when the email is unknown; no owner approval occurs then.
      if (result?.pharmacy_admin_id != null && result?.pharmacy != null) {
        setNotice('New pharmacy entry created and an invitation sent to its contact.');
      } else if (result?.status === 'ACCEPTED') {
        setNotice('This pharmacy is already linked to your organisation.');
      } else {
        setNotice('Claim requested. The pharmacy owner can review it.');
      }
      await load();
    } catch (failure: any) {
      const response = failure?.response?.data;
      setFormError(response?.detail || response?.pharmacy_email?.[0] || failure?.message || 'Claim submission failed.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submit = () => {
    if (submittingRef.current || organizationId == null) return;
    const validation = validatePharmacyClaimEmail(email);
    setFormError(validation);
    if (validation) return;
    const targetId = organizationId;
    const targetEmail = email.trim();
    Alert.alert(
      'Request or invite pharmacy?',
      'If the email belongs to an existing pharmacy, its owner will review the claim. If it is new to ChemistTasker, a pharmacy entry and account invitation will be created immediately.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: () => void sendClaim(targetId, targetEmail) },
      ],
    );
  };

  const scopedHistory = history?.organizationId === organizationId ? history : null;
  const confirmedClaims = scopedHistory?.kind === 'ready' ? scopedHistory.claims : null;
  const historyStatus = scopedHistory?.kind ?? 'loading';

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}>
        <Text variant="headlineSmall" style={styles.title}>Claim a pharmacy</Text>
        <Text style={styles.subtitle}>Existing pharmacies request owner approval. An email not registered on ChemistTasker creates a new pharmacy entry and sends an invitation immediately.</Text>
      </View>
      {organizations.length > 1 ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.cardContent}>
        <Text style={styles.label}>Choose organisation</Text>
        <View style={styles.counts}>{organizations.map(item => <Chip key={item.id} selected={organizationId === item.id} onPress={() => {
          if (organizationId === item.id) return;
          currentRequest.current += 1;
          setChosenOrganizationId(item.id);
          setHistory(null);
          setNotice(null);
          setFormError(null);
          setEmail('');
        }}>{item.label}</Chip>)}</View>
        {organizationId == null ? <Text style={styles.subtitle}>Select the organisation that will make this request.</Text> : null}
      </Card.Content></Card> : null}
      <Card mode="outlined" style={styles.card}>
        <Card.Content style={styles.cardContent}>
          <Text variant="titleMedium" style={styles.label}>New request</Text>
          <TextInput mode="outlined" label="Pharmacy email" value={email} onChangeText={value => { setEmail(value); setFormError(null); }} autoCapitalize="none" autoComplete="email" keyboardType="email-address" editable={!submitting && organizationId != null} maxLength={254} error={!!formError} accessibilityLabel="Pharmacy email address" />
          {formError ? <Text style={styles.error}>{formError}</Text> : null}
          {notice ? <Text style={styles.success}>{notice}</Text> : null}
          <Button mode="contained" loading={submitting} disabled={submitting || organizationId == null} onPress={submit} contentStyle={styles.button}>Request or invite pharmacy</Button>
        </Card.Content>
      </Card>
      <Card mode="outlined" style={styles.card}>
        <Card.Content style={styles.cardContent}>
          <View style={styles.headingRow}>
            <Text variant="titleMedium" style={styles.label}>Claim activity</Text>
            <Button compact onPress={() => setExpanded(!expanded)}>{expanded ? 'Hide' : 'Show'}</Button>
          </View>
          {confirmedClaims ? (
            <View style={styles.counts}>
              <Chip compact>Pending {confirmedClaims.filter(item => item.status === 'PENDING').length}</Chip>
              <Chip compact>Accepted {confirmedClaims.filter(item => item.status === 'ACCEPTED').length}</Chip>
            </View>
          ) : null}
          {expanded && organizationId != null ? (
            <>
              {historyStatus === 'loading' ? (
                <View style={styles.activityStatus} accessibilityLiveRegion="polite">
                  <ActivityIndicator color={colors.primary} accessibilityLabel="Loading claim activity" />
                  <Text style={styles.subtitle}>Loading claim activity…</Text>
                </View>
              ) : historyStatus === 'forbidden' ? (
                <Text style={styles.subtitle} accessibilityLiveRegion="polite">This organisation’s claim activity isn’t available to your account.</Text>
              ) : historyStatus === 'unavailable' ? (
                <>
                  <Text style={styles.subtitle} accessibilityLiveRegion="polite">Couldn’t load claim activity.</Text>
                  <Button mode="outlined" onPress={() => void load()} contentStyle={styles.button}>Try again</Button>
                </>
              ) : (
                <Button mode="text" onPress={() => void load()}>Refresh requests</Button>
              )}
              {confirmedClaims?.length === 0 ? (
                <Text style={styles.subtitle}>No claim requests yet.</Text>
              ) : confirmedClaims?.map(item => (
                <View key={item.id} style={styles.claim}>
                  <View style={styles.headingRow}>
                    <Text style={styles.claimTitle}>{item.pharmacy?.name || 'Pharmacy'}</Text>
                    <Chip compact>{item.status_display || item.status}</Chip>
                  </View>
                  {item.pharmacy?.email ? <Text style={styles.subtitle}>{item.pharmacy.email}</Text> : null}
                  {item.created_at ? <Text style={styles.subtitle}>Requested {new Date(item.created_at).toLocaleDateString('en-AU')}</Text> : null}
                  {item.responded_at ? <Text style={styles.subtitle}>Responded {new Date(item.responded_at).toLocaleDateString('en-AU')}</Text> : null}
                  {item.response_message ? <Text style={styles.subtitle}>{item.response_message}</Text> : item.status === 'PENDING' ? <Text style={styles.subtitle}>Awaiting owner decision</Text> : null}
                </View>
              ))}
            </>
          ) : null}
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  heading: { gap: space.xs },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md },
  title: { color: colors.textPrimary, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, lineHeight: 21 },
  card: { borderRadius: 20, borderColor: colors.border, backgroundColor: colors.surfaceBg },
  cardContent: { gap: space.md },
  label: { color: colors.textPrimary, fontWeight: '700' },
  button: { minHeight: 48 },
  activityStatus: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  counts: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  error: { color: colors.status.red.fg },
  success: { color: colors.primary },
  claim: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: space.md, gap: space.xs },
  claimTitle: { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 },
});
