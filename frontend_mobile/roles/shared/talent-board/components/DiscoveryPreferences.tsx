import React from 'react';
import { View } from 'react-native';
import { Button, Checkbox, Text, TextInput } from 'react-native-paper';
import type { TalentFilters } from '@chemisttasker/shared-core';
import GooglePlacesInput from '../../pharmacies/GooglePlacesInput';

export default function DiscoveryPreferences({ filters, onChange, allowSaved = true }: {
  filters: TalentFilters; onChange: (next: TalentFilters) => void; allowSaved?: boolean;
}) {
  return <View style={{ gap: 8, marginVertical: 12 }}>
    {allowSaved && <Checkbox.Item label="Saved cards" position="leading"
      status={filters.savedOnly ? 'checked' : 'unchecked'}
      onPress={() => onChange({ ...filters, savedOnly: !filters.savedOnly })} />}
    <Text variant="titleSmall">Distance</Text>
    <GooglePlacesInput label="Search from suburb or address" value={filters.originLabel ?? ''}
      onChangeText={originLabel => onChange({ ...filters, originLabel, originLatitude: null, originLongitude: null })}
      onPlaceSelected={place => onChange({ ...filters, originLabel: place.address,
        originLatitude: place.latitude ?? null, originLongitude: place.longitude ?? null,
        maxDistanceKm: filters.maxDistanceKm || '25' })} />
    <TextInput label="Within kilometres" mode="outlined" keyboardType="decimal-pad"
      disabled={filters.originLatitude == null} value={filters.maxDistanceKm ?? ''}
      onChangeText={maxDistanceKm => onChange({ ...filters, maxDistanceKm: maxDistanceKm || null })} />
    <Text variant="bodySmall">Uses saved candidate locations. Profiles without a location are left out while this is on.</Text>
    {filters.originLatitude != null && <Button onPress={() => onChange({ ...filters,
      originLatitude: null, originLongitude: null, originLabel: '', maxDistanceKm: null })}>Clear distance</Button>}
    <Text variant="titleSmall">Weekday hourly preference</Text>
    <TextInput label="Minimum $/hour" mode="outlined" keyboardType="decimal-pad" value={filters.minHourlyRate ?? ''}
      onChangeText={minHourlyRate => onChange({ ...filters, minHourlyRate: minHourlyRate || null })} />
    <TextInput label="Maximum $/hour" mode="outlined" keyboardType="decimal-pad" value={filters.maxHourlyRate ?? ''}
      onChangeText={maxHourlyRate => onChange({ ...filters, maxHourlyRate: maxHourlyRate || null })} />
    <Text variant="bodySmall">Matches the worker's saved weekday preference, where provided. Booking terms are agreed separately.</Text>
  </View>;
}
