import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { InfoNote, ParityPage } from '@/features/parity/ParityUI';
import { TeamCover } from '@/features/workforce/TeamCover';

export default function TeamCoverScreen() {
  const params = useLocalSearchParams<{ pharmacy_id?: string }>();
  const id = typeof params.pharmacy_id === 'string' && /^[1-9]\d*$/.test(params.pharmacy_id) ? Number(params.pharmacy_id) : 0;
  return <ParityPage title="Team cover" subtitle="Review invitations and your own staff terms for this pharmacy.">
    {Number.isSafeInteger(id) && id > 0 ? <TeamCover pharmacyId={id} /> : <InfoNote title="Choose a pharmacy">Open team cover from your roster or a current invitation.</InfoNote>}
  </ParityPage>;
}
