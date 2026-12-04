import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import PublicHubBrowserHandoff from '@/features/explore/PublicHubBrowserHandoff';
export default function PublicHubPostDetail() { const { id } = useLocalSearchParams<{ id: string }>(); return <PublicHubBrowserHandoff key={String(id)} postId={id ?? ''} />; }
