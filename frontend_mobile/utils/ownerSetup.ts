import AsyncStorage from '@react-native-async-storage/async-storage';
import { countOwnedPharmaciesFromUser, fetchPharmaciesService, getOnboarding } from '@chemisttasker/shared-core';
import type { User } from '../context/AuthContext';

export type OwnerSetupStatus = {
  onboardingExists: boolean;
  onboardingComplete: boolean;
  pharmaciesCount: number;
  numberOfPharmacies: number;
  nextPath: string | null;
};

type OwnerOnboardingStatusSource = Awaited<ReturnType<typeof getOnboarding>> & {
  number_of_pharmacies?: number | string | null;
  submitted_for_verification?: boolean | null;
  username?: string | null;
  phone_number?: string | null;
  role?: string | null;
};

const OWNER_ONBOARDING_PATH = '/setup/owner/onboarding';
const OWNER_PHARMACIES_PATH = '/setup/owner/pharmacies';
const OWNER_DASHBOARD_PATH = '/owner/dashboard';
const OWNER_PHARMACY_SETUP_SKIPPED_KEY = 'owner_pharmacy_setup_skipped';

export async function markOwnerPharmacySetupSkipped() {
  await AsyncStorage.setItem(OWNER_PHARMACY_SETUP_SKIPPED_KEY, 'true');
}

export async function clearOwnerPharmacySetupSkipped() {
  await AsyncStorage.removeItem(OWNER_PHARMACY_SETUP_SKIPPED_KEY);
}

async function isOwnerPharmacySetupSkipped() {
  return (await AsyncStorage.getItem(OWNER_PHARMACY_SETUP_SKIPPED_KEY)) === 'true';
}

export async function getOwnerSetupStatus(user?: User | null, isCurrent: () => boolean = () => true): Promise<OwnerSetupStatus> {
  const ensureCurrent = () => {
    if (!isCurrent()) throw new Error('Owner setup read is no longer current.');
  };
  ensureCurrent();
  const ownedPharmaciesCount = countOwnedPharmaciesFromUser(user);
  if (ownedPharmaciesCount > 0) {
    await clearOwnerPharmacySetupSkipped().catch(() => null);
    return {
      onboardingExists: true,
      onboardingComplete: true,
      pharmaciesCount: ownedPharmaciesCount,
      numberOfPharmacies: ownedPharmaciesCount,
      nextPath: null,
    };
  }

  let onboarding: OwnerOnboardingStatusSource;
  try {
    onboarding = await getOnboarding('owner');
  } catch (error: any) {
    ensureCurrent();
    if (error?.status === 404 || error?.response?.status === 404) {
      return {
        onboardingExists: false,
        onboardingComplete: false,
        pharmaciesCount: 0,
        numberOfPharmacies: 1,
        nextPath: OWNER_ONBOARDING_PATH,
      };
    }
    throw error;
  }
  ensureCurrent();
  const numberOfPharmacies = Math.max(1, Number(onboarding?.number_of_pharmacies) || 1);
  const onboardingComplete = Boolean(
    onboarding?.submitted_for_verification || (
      onboarding?.first_name &&
      onboarding?.last_name &&
      onboarding?.username &&
      onboarding?.phone_number &&
      onboarding?.role
    )
  );

  if (!onboardingComplete) {
    return {
      onboardingExists: true,
      onboardingComplete: false,
      pharmaciesCount: 0,
      numberOfPharmacies,
      nextPath: OWNER_ONBOARDING_PATH,
    };
  }

  const pharmacies: any = await fetchPharmaciesService({});
  ensureCurrent();
  const pharmacyList = Array.isArray(pharmacies?.results) ? pharmacies.results : Array.isArray(pharmacies) ? pharmacies : [];
  const pharmaciesCount = pharmacyList.length;
  const skippedPharmacySetup = pharmaciesCount === 0 ? await isOwnerPharmacySetupSkipped() : false;
  ensureCurrent();

  if (pharmaciesCount > 0) {
    await clearOwnerPharmacySetupSkipped().catch(() => null);
  }

  return {
    onboardingExists: true,
    onboardingComplete: true,
    pharmaciesCount,
    numberOfPharmacies,
    nextPath: pharmaciesCount > 0 || skippedPharmacySetup ? null : OWNER_PHARMACIES_PATH,
  };
}

export const ownerSetupPaths = {
  onboarding: OWNER_ONBOARDING_PATH,
  pharmacies: OWNER_PHARMACIES_PATH,
  dashboard: OWNER_DASHBOARD_PATH,
};
