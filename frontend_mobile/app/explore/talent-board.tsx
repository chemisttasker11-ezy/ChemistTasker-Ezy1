import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Chip, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  talentFeedParams,
  projectPublicTalentCandidate, skillLabel,
  type TalentFilters,
} from '@chemisttasker/shared-core';
import registry from '@chemisttasker/shared-core/skills_registry.json';
import { useTalentFeed } from '@/roles/shared/talent-board/useTalentFeed';
import DiscoveryPreferences from '@/roles/shared/talent-board/components/DiscoveryPreferences';
import { useAuth } from '@/context/AuthContext';
import { colors, radius, space, touch } from '@/constants/tokens';

const clear: TalentFilters = {
  search: '', roles: [], states: [], workTypes: [], skills: [],
  willingToTravel: false, placementSeeker: false,
  availabilityStart: null, availabilityEnd: null,
};

export default function PublicTalentBoard() {
  const router = useRouter();
  const params = useLocalSearchParams<{ reference_code?: string }>();
  const { user } = useAuth();
  const account = String(user?.id ?? 'anonymous');
  const referenceCode = String(params.reference_code ?? '').trim();
  const role = String(user?.role || '').toUpperCase();
  const workspace = role === 'OWNER' ? '/owner/talent-board'
    : ['ORGANIZATION','ORG_OWNER','ORG_ADMIN','ORG_STAFF','CHIEF_ADMIN','REGION_ADMIN'].includes(role)
      ? '/organization/talent-board' : role === 'PHARMACIST'
        ? '/pharmacist/talent-board' : role === 'OTHER_STAFF'
          ? '/otherstaff/talent-board' : '/explorer/talent-board';
  const [filters, setFilters] = useState<TalentFilters>(clear);
  const [page, setPage] = useState(1);
  const feed = useTalentFeed({ publicMode: true, scopeKey: account,
    params: talentFeedParams(filters, page, 10, referenceCode) });
  const { loading, error, reload: load } = feed;
  const rows = useMemo(() => feed.posts.map(post => projectPublicTalentCandidate(post, registry as any)), [feed.posts]);
  const complete = !loading && !error;
  useEffect(() => setPage(1), [filters, referenceCode]);
  const pageCount = Math.max(1, Math.ceil(feed.totalCount / 10));
  useEffect(() => { if (!loading && page > pageCount) setPage(pageCount); }, [loading, page, pageCount]);
  const shown = rows;
  const options = (key: 'roles'|'states'|'workTypes'|'skills', values: string[]) => {
    const current = filters[key];
    const label = {roles:'Role',states:'State',workTypes:'Work type',skills:'Skill'}[key];
    return values.map(value => <Chip key={key + value}
      accessibilityLabel={label + ' ' + value}
      selected={current.includes(value)}
      onPress={() => setFilters(previous => ({
        ...previous, [key]: previous[key].includes(value)
          ? previous[key].filter(item => item !== value) : [...previous[key], value],
      }))}>{key === 'skills' ? skillLabel(registry as any, value) : value}</Chip>);
  };
  const workTypes = feed.facets.work_types;
  const skillOptions = [...new Set([...Object.values(feed.facets.role_skills).flat(), ...feed.facets.software])].sort();
  const landing = referenceCode
    ? '/explore/talent-board?reference_code=' + encodeURIComponent(referenceCode)
    : '/explore/talent-board';
  const setDate = (key: 'availabilityStart'|'availabilityEnd', value: string) =>
    setFilters(previous => ({ ...previous, [key]: value || null }));

  return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Button mode="text" icon="arrow-left"
        onPress={() => router.canGoBack() ? router.back() : router.replace('/explore' as any)}>Explore</Button>
      <Text variant="headlineMedium" style={styles.title}>Discover pharmacy talent</Text>
      <Text style={styles.muted}>Only publicly shared skills and availability. Private contact details are not displayed.</Text>
      <TextInput mode="outlined" label="Search" accessibilityLabel="Search talent"
        value={filters.search}
        onChangeText={search => setFilters(previous => ({ ...previous, search }))} />
      <Text accessibilityRole="header" style={styles.title}>Role</Text>
      <View style={styles.filters} accessibilityLabel="Role filters">{options('roles', feed.facets.roles)}</View>
      <Text accessibilityRole="header" style={styles.title}>State</Text>
      <View style={styles.filters} accessibilityLabel="State filters">{options('states', feed.facets.states)}</View>
      <Text accessibilityRole="header" style={styles.title}>Work type</Text>
      <View style={styles.filters} accessibilityLabel="Work type filters">{options('workTypes', workTypes)}</View>
      <Text accessibilityRole="header" style={styles.title}>Skill</Text>
      <View style={styles.filters} accessibilityLabel="Skill filters">
        {skillOptions.length ? options('skills', skillOptions)
          : <Chip accessibilityLabel="Skill filters unavailable" disabled>No skills to filter</Chip>}
      </View>
      <View style={styles.filters}>
        <Chip selected={filters.willingToTravel} onPress={() =>
          setFilters(previous => ({ ...previous, willingToTravel: !previous.willingToTravel }))}>Travel</Chip>
        <Chip selected={filters.placementSeeker} onPress={() =>
          setFilters(previous => ({ ...previous, placementSeeker: !previous.placementSeeker }))}>Placement</Chip>
      </View>
      <DiscoveryPreferences filters={filters} onChange={setFilters} allowSaved={false} />
      <Text accessibilityRole="header" style={styles.title}>Availability</Text>
      <View style={styles.filters} accessibilityLabel="Availability filters">
        <TextInput mode="outlined" label="Availability start (YYYY-MM-DD)"
          accessibilityLabel="Availability start"
          value={filters.availabilityStart ?? ''}
          onChangeText={value => setDate('availabilityStart',value)} />
        <TextInput mode="outlined" label="Availability end (YYYY-MM-DD)"
          accessibilityLabel="Availability end"
          value={filters.availabilityEnd ?? ''}
          onChangeText={value => setDate('availabilityEnd',value)} />
      </View>
      <Button mode="outlined" onPress={() => {setFilters(clear);setPage(1);}}>Clear filters</Button>
      {loading && !rows.length ? <ActivityIndicator /> : null}
      {error ? <View style={styles.status}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Button onPress={() => void load()}>Retry</Button></View> : null}
      {complete ? <Text style={styles.muted}>{feed.totalCount} public candidates</Text> : null}
      {shown.map(item => <Card key={item.id} mode="outlined" style={styles.card}>
        <Card.Content style={styles.cardBody}>
          <Text variant="titleMedium" style={styles.title}>{item.role}</Text>
          <Text style={styles.muted}>{(item.ratingCount ?? 0) > 0
            ? `${(item.ratingAverage ?? 0).toFixed(1)} (${item.ratingCount})` : 'No reviews yet'}</Text>
          {item.city || item.state ? <Text style={styles.muted}>{[item.city,item.state].filter(Boolean).join(', ')}</Text> : null}
          {item.availabilitySummary ? <Text style={styles.muted}>{item.availabilitySummary}</Text> : null}
          {item.workTypes.length ? <Text style={styles.muted}>{item.workTypes.join(' · ')}</Text> : null}
          <Button mode="outlined" contentStyle={styles.button} onPress={() =>
            router.push(user ? workspace as any : { pathname: '/login', params: { returnTo: landing } } as any)}>
            {user ? 'Open talent workspace' : 'Sign in to contact talent'}
          </Button>
        </Card.Content>
      </Card>)}
      {complete && !shown.length ? <Text>No public candidates match these filters.</Text> : null}
      {complete && page > 1 ? <Button onPress={() => setPage(value => value - 1)}>Previous results</Button> : null}
      {complete && page * 10 < feed.totalCount ?
        <Button onPress={() => setPage(value => value + 1)}>Next results</Button> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, paddingBottom: space['3xl'], gap: space.md },
  title: { color: colors.textPrimary, fontWeight: '700' },
  muted: { color: colors.textSecondary, lineHeight: 22 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  card: { borderColor: colors.border, backgroundColor: colors.surfaceBg, borderRadius: radius.card },
  cardBody: { gap: space.sm },
  button: { minHeight: touch.min },
  status: { gap: space.md },
  error: { color: colors.status.red.fg },
});
