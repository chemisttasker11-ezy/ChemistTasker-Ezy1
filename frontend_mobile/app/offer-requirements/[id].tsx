import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ParityPage } from '@/features/parity/ParityUI';
import { ContentState } from '@/components/ui/ContentState';
import { useRootBackAction } from '@/components/RootPageHeader';
import { OfferRequirementsDetail } from '@/features/offers/OfferRequirements';
import { positiveOfferId } from '@/features/offers/requirementPresentation';

export default function OfferRequirementsScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = positiveOfferId(params.id);
  const { handleBack } = useRootBackAction({ active: false });
  return <ParityPage title="Booking requirements" subtitle="Review the current conditions for this offer.">
    {id ? <OfferRequirementsDetail key={id} offerId={id} onUnavailable={handleBack} />
      : <ContentState kind="forbidden" title="Offer unavailable"
        description="This link is not valid. Open a current offer or its booking requirements alert."
        actionLabel="Leave this offer" onAction={handleBack} />}
  </ParityPage>;
}
