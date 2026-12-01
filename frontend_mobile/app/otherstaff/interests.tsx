import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function OtherStaffInterestsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: '/otherstaff/talent-board', params }} />;
}
