import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Searchbar } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { MarketplaceCategory } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui/ContentState';
import { chemistTaskerApi } from '@/config/api';
import { useAuth } from '@/context/AuthContext';
import { ActionButtons, ParityPage, Section } from '@/features/parity/ParityUI';
import {
  browseModes, browseQuery, categorySlug, normalizeBrowseMode,
} from '@/features/parity/marketplaceBrowseModel';
import { getSessionGeneration } from '@/utils/authSession';

type CategoryRead =
  | { kind: 'loading' | 'unavailable' }
  | { kind: 'ready'; rows: MarketplaceCategory[] };

const chips = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;

export default function MarketplaceFilters() {
  const { user } = useAuth();
  return <FilterEditor key={`${user?.id ?? 'signed-out'}:${getSessionGeneration()}`} />;
}

function FilterEditor() {
  const router = useRouter();
  const params = useLocalSearchParams<{ search?: string; category?: string; mode?: string }>();
  const [query, setQuery] = useState(String(params.search ?? ''));
  const [category, setCategory] = useState(String(params.category ?? ''));
  const [mode, setMode] = useState(normalizeBrowseMode(params.mode));
  const [categories, setCategories] = useState<CategoryRead>({ kind: 'loading' });
  const pending = useRef<symbol | null>(null);

  useEffect(() => {
    setQuery(String(params.search ?? ''));
    setCategory(String(params.category ?? ''));
    setMode(normalizeBrowseMode(params.mode));
  }, [params.search, params.category, params.mode]);

  const loadCategories = useCallback(async () => {
    if (pending.current) return;
    const request = Symbol();
    const session = getSessionGeneration();
    pending.current = request;
    const isCurrent = () => pending.current === request && session === getSessionGeneration();
    setCategories({ kind: 'loading' });
    try {
      const rows = await chemistTaskerApi.marketplace.listCategories();
      if (isCurrent()) setCategories({ kind: 'ready', rows });
    } catch {
      if (isCurrent()) setCategories({ kind: 'unavailable' });
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, []);

  useEffect(() => {
    void loadCategories();
    return () => {
      pending.current = null;
    };
  }, [loadCategories]);

  function clearFilters() {
    setQuery('');
    setCategory('');
    setMode('');
  }

  function showResults() {
    router.replace({
      pathname: '/marketplace',
      params: browseQuery({ search: query, category, mode }),
    });
  }

  return (
    <ParityPage title="Marketplace filters" subtitle="Narrow approved ordinary goods by category and exchange type.">
      <Searchbar value={query} onChangeText={setQuery} placeholder="Search Marketplace" accessibilityLabel="Search Marketplace" />
      <Section title="Categories">
        {categories.kind === 'loading' ? <ContentState kind="loading" compact title="Checking categories" /> : null}
        {categories.kind === 'unavailable' ? (
          <ContentState kind="error" compact title="Categories couldn’t load"
            description="You can still search, choose an exchange type or keep your current category."
            onAction={() => void loadCategories()} />
        ) : null}
        <View style={chips}>
          <Chip selected={!category} accessibilityState={{ selected: !category }} onPress={() => setCategory('')}>All</Chip>
          {categories.kind === 'ready' ? categories.rows.map(row => {
            const value = categorySlug(row);
            if (!value) return null;
            return <Chip key={row.id} selected={category === value} accessibilityState={{ selected: category === value }}
              onPress={() => setCategory(value)}>{row.name}</Chip>;
          }) : null}
        </View>
      </Section>
      <Section title="Exchange type">
        <View style={chips}>
          {browseModes.map(({ value, label }) => (
            <Chip key={value || 'all'} selected={mode === value} accessibilityState={{ selected: mode === value }}
              onPress={() => setMode(value)}>{label}</Chip>
          ))}
        </View>
      </Section>
      <ActionButtons>
        <Button mode="outlined" onPress={clearFilters}>Clear filters</Button>
        <Button mode="contained" onPress={showResults}>Show results</Button>
      </ActionButtons>
    </ParityPage>
  );
}
