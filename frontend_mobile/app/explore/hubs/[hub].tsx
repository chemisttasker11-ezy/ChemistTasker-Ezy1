import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import PublicHubBrowserHandoff from '@/features/explore/PublicHubBrowserHandoff';
export default function PublicHubFeed() { const { hub } = useLocalSearchParams<{ hub: string }>(); return <PublicHubBrowserHandoff key={String(hub)} hub={hub} />; }
