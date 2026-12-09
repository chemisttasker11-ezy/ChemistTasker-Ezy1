import React, { useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { useGuardedNavigation } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import PharmacyForm from './PharmacyForm';

type Role = 'admin' | 'organization' | 'owner';

export default function EditPharmacyRoute({ role }: { role: Role }) {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const guardedNavigation = useGuardedNavigation();
    const { user, isLoading, identityGeneration } = useAuth();
    const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
    const pharmacyId = typeof id === 'string' && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
    const backToPharmacies = () => router.replace(`/${role}/pharmacies`);
    const signIn = () => router.replace({ pathname: '/login', params: { returnTo: `/${role}/pharmacies/${pharmacyId}/edit` } });
    const leave = () => router.canGoBack() ? router.back() : backToPharmacies();

    if (isLoading || (user && identityGeneration !== generation)) {
        return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator accessibilityLabel="Checking access to this pharmacy" /></View>;
    }
    if (!pharmacyId || !user) {
        return (
            <ScrollView contentContainerStyle={{ padding: 16 }}>
                <ContentState kind="forbidden" title={pharmacyId ? 'Sign in to edit this pharmacy' : 'Pharmacy link unavailable'}
                    description={pharmacyId ? 'Open the pharmacy again with an account that can edit it.' : 'Choose a pharmacy from your workspace.'}
                    actionLabel={pharmacyId ? 'Sign in' : 'Back to pharmacies'}
                    onAction={pharmacyId ? signIn : backToPharmacies} />
            </ScrollView>
        );
    }
    return (
        <PharmacyForm key={JSON.stringify([generation, user.id, role, pharmacyId])}
            mode="edit" pharmacyId={pharmacyId} onSuccess={leave}
            onCancel={() => guardedNavigation(leave)} onBackToPharmacies={backToPharmacies} onEditSignIn={signIn} />
    );
}
