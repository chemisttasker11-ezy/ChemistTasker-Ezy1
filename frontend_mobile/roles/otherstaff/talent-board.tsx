import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import TalentBoard from '@/roles/shared/talent-board';

export default function OtherStaffTalentBoardScreen() {
  const { compose, publish_availability, pitch } = useLocalSearchParams();
  return <TalentBoard postShiftRoute="/owner/post-shift"
    openPitchOnMount={compose === '1' || publish_availability === '1' || pitch === '1'} />;
}
