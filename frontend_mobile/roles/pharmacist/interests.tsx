import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

/** Keep existing profile and notification links on the canonical Talent Board. */
export default function PharmacistInterestsScreen() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: '/pharmacist/talent-board', params }} />;
}
