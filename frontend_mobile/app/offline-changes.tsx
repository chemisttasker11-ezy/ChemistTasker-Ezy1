import React from 'react';
import { ScrollView } from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { RootPageHeader } from '../components/RootPageHeader';
import OfflineActionsPanel from '../features/nextShift/OfflineActionsPanel';

export default function OfflineChangesScreen() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) return <Redirect href="/" />;
  return <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
    <RootPageHeader title="Saved changes" />
    <ScrollView contentContainerStyle={{ padding: 20 }}><OfflineActionsPanel /></ScrollView>
  </SafeAreaView>;
}
