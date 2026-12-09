import React from 'react';
import { Platform, ScrollView } from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { RootPageHeader } from '../components/RootPageHeader';
import OfflineActionsPanel from '../features/nextShift/OfflineActionsPanel';
import { InfoNote } from '../features/parity/ParityUI';

export default function OfflineChangesScreen() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) return <Redirect href="/" />;
  return <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
    <RootPageHeader title="Saved changes" />
    <ScrollView contentContainerStyle={{ padding: 20 }}>
      {Platform.OS === 'web' ? <InfoNote title="Saved changes are on your mobile device">
        To review them, open ChemistTasker on the phone where you made the changes.
      </InfoNote> : <OfflineActionsPanel />}
    </ScrollView>
  </SafeAreaView>;
}
