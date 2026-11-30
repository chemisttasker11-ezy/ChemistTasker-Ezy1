import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { InfoNote, ParityPage } from '@/features/parity/ParityUI';
import { OfferRequirementsDetail } from '@/features/offers/OfferRequirements';
import { positiveOfferId } from '@/features/offers/requirementPresentation';

export default function OfferRequirementsScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = positiveOfferId(params.id);
  return <ParityPage title="Booking requirements" subtitle="Review the current conditions for this offer.">
    {id ? <OfferRequirementsDetail key={id} offerId={id} />
      : <InfoNote title="Offer unavailable">Open a current offer or its booking requirements alert.</InfoNote>}
  </ParityPage>;
}
