import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ParityPage } from '@/features/parity/ParityUI';
import { ContentState } from '@/components/ui';
import { TeamCover } from '@/features/workforce/TeamCover';

export default function TeamCoverScreen() {
  const router = useRouter();
  const openRoster = () => router.replace('/my-roster');
  const params = useLocalSearchParams<{ pharmacy_id?: string }>();
  const id = typeof params.pharmacy_id === 'string' && /^[1-9]\d*$/.test(params.pharmacy_id) ? Number(params.pharmacy_id) : 0;
  return <ParityPage title="Team cover" subtitle="Review invitations and your own staff terms for this pharmacy.">
    {Number.isSafeInteger(id) && id > 0 ? <TeamCover pharmacyId={id} onExit={openRoster} /> : (
      <ContentState kind="error" title="Choose a pharmacy" description="Open team cover from your roster or a current invitation."
        actionLabel="Open my roster" onAction={openRoster} />
    )}
  </ParityPage>;
}
