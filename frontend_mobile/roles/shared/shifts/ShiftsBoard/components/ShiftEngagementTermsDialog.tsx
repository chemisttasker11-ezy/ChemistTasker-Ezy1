import { formatSlotLabel } from '@chemisttasker/shared-core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Square, SquareCheck } from 'lucide-react-native';
import type {
  ShiftEngagementTerms,
  ShiftOffer,
  ShiftOfferAcceptancePayload,
} from '@chemisttasker/shared-core';
import { BottomSheet, Button, Pill, ScalePressable } from '@/components/ui';
import { colors, font, radius, space, touch, type } from '@/constants/tokens';
import type { TermsAcceptanceStatus } from '../../workerShiftDetailLogic';
import { CancellationPolicyConsent, CancellationPolicyReview, currentCancellationTerms } from '../../cancellation-policy-review';
import { requirementModeLabel } from '@/features/offers/requirementPresentation';

type Props = {
  visible: boolean;
  offers: ShiftOffer[];
  loading?: boolean;
  status?: TermsAcceptanceStatus;
  error?: string | null;
  onDismiss: () => void;
  onConfirm: (payload: ShiftOfferAcceptancePayload) => Promise<void> | void;
  onOpenPaymentProfile?: () => void;
  onRetry?: () => void;
};

const termsFor = (offer: ShiftOffer): ShiftEngagementTerms | null =>
  (offer.engagementTermsPreview as ShiftEngagementTerms | null | undefined) ?? null;
const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

export default function ShiftEngagementTermsDialog({
  visible,
  offers,
  loading = false,
  status,
  error = null,
  onDismiss,
  onConfirm,
  onOpenPaymentProfile,
  onRetry,
}: Props) {
  const [accepted, setAccepted] = useState(false);
  const [contractorConfirmed, setContractorConfirmed] = useState(false);
  const [cancellationAcceptedFor, setCancellationAcceptedFor] = useState<ShiftOffer[] | null>(null);
  const recordedPolicy = useRef<ShiftOffer[] | null>(null);
  const liveOffers = useRef<ShiftOffer[] | null>(null);
  liveOffers.current = visible ? offers : null;
  if (recordedPolicy.current !== liveOffers.current) recordedPolicy.current = null;

  useEffect(() => {
    if (visible) {
      setAccepted(false);
      setContractorConfirmed(false);
      recordedPolicy.current = null;
      setCancellationAcceptedFor(null);
    }
  }, [visible, offers]);

  const terms = useMemo(
    () => offers.map(termsFor).filter(Boolean) as ShiftEngagementTerms[],
    [offers],
  );
  const primary = terms[0] ?? null;
  const blocked = terms.some((item) => item.blocked);
  const hasScheduleOverlap = terms.some((item) => item.scheduleOverlapWarning === true);
  const requiresAcceptance = terms.some((item) => item.acceptanceRequired);
  const contractor = terms.some((item) => item.engagementKind === 'INDEPENDENT_CONTRACTOR');
  const recruitment = terms.some((item) => Boolean(item.recruitmentTerms));
  const acceptanceLabel = recruitment
    ? 'I have reviewed and accept these vacancy terms and advertised pay.'
    : 'I have reviewed and accept these shift engagement terms, dates and agreed rates.';
  const occurrences = terms.flatMap((item) => item.occurrences ?? []);
  const isReloading = loading || status === 'reloading';
  const isFresh = !status || status === 'fresh';
  const policyOffers = offers.filter(offer => termsFor(offer)?.cancellationPolicyConsentRequired === true);
  const requiresCancellationConsent = policyOffers.length > 0;
  const policyUnavailable = policyOffers.some(offer => !currentCancellationTerms(termsFor(offer)));
  const policyAccepted = cancellationAcceptedFor === offers;
  const showRetry = (policyUnavailable || !primary || status === 'failed' || status === 'reloading' || status === 'stale') && Boolean(onRetry);
  const canConfirm =
    Boolean(primary)
    && isFresh
    && !blocked
    && (!requiresAcceptance || accepted)
    && (!contractor || contractorConfirmed)
    && (!policyOffers.length || (!policyUnavailable && policyAccepted))
    && !isReloading;

  return (
    <BottomSheet
      open={visible}
      onClose={loading ? () => {} : onDismiss}
      dismissable={!loading}
      title={recruitment ? 'Review vacancy offer' : 'Review shift engagement terms'}
      footer={
        <View style={styles.footerRow}>
          <Button label="Cancel" variant="outlined" onPress={onDismiss} disabled={loading} style={styles.actionBtn} />
          {showRetry ? (
            <Button
              label={isReloading ? 'Reloading...' : 'Retry reload'}
              onPress={onRetry ?? (() => {})}
              disabled={isReloading}
              style={styles.actionBtn}
            />
          ) : (
            <Button
              label={loading ? (requiresCancellationConsent ? 'Accepting...' : 'Confirming...')
                : (requiresCancellationConsent || hasScheduleOverlap) ? 'Accept offer' : 'Accept & confirm'}
              disabled={!canConfirm}
              onPress={() => {
                if (!canConfirm || (policyOffers.length && (liveOffers.current !== offers || recordedPolicy.current !== offers))) return;
                return onConfirm({
                  engagementTermsAccepted: requiresAcceptance ? accepted : undefined,
                  independentContractorStatusConfirmed: contractor ? contractorConfirmed : undefined,
                  ...(policyOffers.length && policyAccepted ? { cancellationPolicyAccepted: true } : {}),
                });
              }}
              style={styles.actionBtn}
            />
          )}
        </View>
      }
    >
      <View style={styles.content}>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {isFresh && hasScheduleOverlap ? (
              <View style={styles.callout}>
                <Text accessibilityRole="alert" style={styles.warning}>This offer overlaps work already in your schedule. You can accept the offer without reserving the shift. Resolve the clash before the booking can be confirmed.</Text>
              </View>
            ) : null}
            {showRetry ? (
              <View style={styles.callout}>
                <Text style={styles.warning}>
                  Updated terms could not be loaded. Please retry to load the latest terms.
                </Text>
                <Button label="Retry reload" variant="outlined" onPress={onRetry ?? (() => {})} disabled={isReloading} />
              </View>
            ) : null}
            {blocked ? (
              <View style={styles.callout}>
                <Text style={styles.error}>
                  These terms cannot be accepted yet. Complete the required payment/onboarding details first.
                </Text>
                {onOpenPaymentProfile ? (
                  <Button label="Open private payment profile" variant="outlined" onPress={onOpenPaymentProfile} />
                ) : null}
              </View>
            ) : primary ? (
              <>
                <View style={styles.chips}>
                  {primary.paymentPreference ? <Pill label={`Payment: ${primary.paymentPreference}`} outlined /> : null}
                  {primary.settlementChannel && !recruitment ? <Pill label={`Settlement: ${primary.settlementChannel}`} outlined /> : null}
                  {primary.awardClassification ? <Pill label={`Award: ${primary.awardClassification}`} tone="violet" /> : null}
                  {primary.payBasis ? <Pill label={`Basis: ${primary.payBasis}`} outlined /> : null}
                </View>

                {primary.facilitatorNotice ? <Text style={styles.notice}>{primary.facilitatorNotice}</Text> : null}
                {primary.relationshipNotice && !recruitment ? <Text style={styles.notice}>{primary.relationshipNotice}</Text> : null}
                {primary.payrollSetupStatus === 'DEFERRED' ? (
                  <View style={styles.callout}>
                    <Text style={styles.warning}>
                      {primary.payrollSetupNotice || 'ChemistTasker Payroll setup is deferred. Assignment and timesheets can continue.'}
                      {primary.payrollMissingFields?.length
                        ? ` Complete later: ${primary.payrollMissingFields.map((field) => field.replaceAll('_', ' ')).join(', ')}.`
                        : ''}
                      {' Your TFN and super identifiers remain private and are not shared with the pharmacy.'}
                    </Text>
                    {onOpenPaymentProfile ? (
                      <Button label="Complete private payment profile" variant="outlined" onPress={onOpenPaymentProfile} />
                    ) : null}
                  </View>
                ) : null}
                {primary.awardPayrollReviewRequired ? (
                  <Text style={styles.warning}>
                    Assignment can proceed, but ChemistTasker Payroll needs an Award/overtime review before activation.
                    {primary.awardPayrollReviewReasons?.length ? ` ${primary.awardPayrollReviewReasons.join(' ')}` : ''}
                  </Text>
                ) : null}

                <Text style={styles.heading}>{recruitment ? 'Vacancy details' : 'Agreed shift details'}</Text>
                {recruitment && primary.relationshipNotice ? <Text style={styles.notice}>{primary.relationshipNotice}</Text> : null}
                {occurrences.map((item, index) => (
                  <View key={`${item.slotId ?? 'shift'}-${item.date}-${index}`}>
                    <Text style={styles.row}>
                      {formatSlotLabel(item)}
                      {item.agreedRate ? ` · Final ${item.agreedRate}/hr` : ''}
                      {item.unpaidBreakMinutes !== undefined ? ` · Unpaid break: ${item.unpaidBreakMinutes} minutes` : ''}
                    </Text>
                    {item.awardFloorRate || item.ownerBonus || item.postedRate ? (
                      <Text style={styles.caption}>
                        {item.awardFloorRate ? `Award floor ${item.awardFloorRate}/hr` : ''}
                        {item.ownerBonus && Number(item.ownerBonus) > 0 ? ` + bonus ${item.ownerBonus}/hr` : ''}
                        {item.postedRate ? ` · posted/agreed input ${item.postedRate}/hr` : ''}
                      </Text>
                    ) : null}
                  </View>
                ))}

                {offers.map(offer => { const item = termsFor(offer); return item?.requirements?.length ? <View style={styles.callout} key={`requirements-${offer.id}`}>
                  <Text style={styles.heading}>Offer #{offer.id} · Booking requirements version {item.requirementsVersion}</Text>
                  {item.requirements.map(requirement => <Text key={requirement.code} style={styles.row}>
                    {requirement.label} · {requirementModeLabel[requirement.mode]}
                  </Text>)}
                  <Text style={styles.notice}>Accepting acknowledges these conditions. Missing evidence can be completed in your profile before the pharmacy’s final confirmation. You can review updated requirements or decline the offer from Offers.</Text>
                </View> : null; })}
                {isFresh && offers.map((offer) => {
                  const item = termsFor(offer);
                  const review = item?.incomeEstimate;
                  if (!review) return null;
                  const gst = review.gstCents != null ? aud.format(review.gstCents / 100)
                    : review.gstStatus === 'NOT_APPLICABLE' ? 'Not applicable' : 'Not confirmed';
                  const superPay = review.superCents != null && review.agreedSuperPercent != null
                    ? `${aud.format(review.superCents / 100)} on top (${review.agreedSuperPercent}%)`
                    : review.superStatus === 'ADVERTISED_RATE' && item?.recruitmentTerms?.superPercent != null
                      ? `${item.recruitmentTerms.superPercent}% advertised` : 'Amount not confirmed';
                  const payDetailsUnconfirmed = review.gstStatus === 'UNCONFIRMED' || review.superStatus === 'UNCONFIRMED';
                  return <View key={`pay-review-${offer.id}`} style={styles.callout}>
                    <Text style={styles.heading} accessibilityRole="header">{offers.length > 1 ? `Offer #${offer.id} · Pay summary` : 'Pay summary'}</Text>
                    <Text style={styles.row}>
                      {review.status === 'NOT_SCHEDULED' ? 'No shift total: this vacancy has no scheduled shift.' :
                        review.status === 'ESTIMATED' && review.scheduledBaseCents != null
                          ? `Estimated scheduled base pay (AUD): ${aud.format(review.scheduledBaseCents / 100)}`
                          : 'Estimated scheduled base pay is unavailable.'}
                    </Text>
                    <Text style={styles.notice}>GST: {gst}</Text>
                    {review.scheduledPaymentCents != null && <Text style={styles.notice}>Estimated shift payment: {aud.format(review.scheduledPaymentCents / 100)}</Text>}
                    <Text style={styles.notice}>Super: {superPay}</Text>
                    {review.status === 'ESTIMATED' && <Text style={styles.notice}>
                      Estimates use the quoted rates and scheduled time less unpaid breaks.
                      {payDetailsUnconfirmed && ' You can accept while confirming outstanding GST or super details with the pharmacy.'}
                    </Text>}
                  </View>;
                })}
                {isFresh && offers.map((offer) => {
                  const item = termsFor(offer);
                  const review = item?.cancellationCompensation;
                  if (item?.cancellationPolicyConsentRequired) {
                    return review && currentCancellationTerms(item) ? <CancellationPolicyReview key={offer.id} policy={review}
                      label={offers.length > 1 ? 'Offer #' + offer.id + ' · Cancellation pay' : 'Cancellation pay'} /> : null;
                  }
                  if (!review?.noticeBands.length) return null;
                  const bands = review.noticeBands;
                  return <View key={`cancellation-review-${offer.id}`} style={styles.callout}>
                    <Text style={styles.heading} accessibilityRole="header">{offers.length > 1 ? `Offer #${offer.id} · Cancellation pay` : 'Cancellation pay'}</Text>
                    <Text style={styles.notice}>If the pharmacy cancels a confirmed shift and cancellation pay applies, it is based on your agreed pay for the cancelled work. This is separate from platform booking fees.</Text>
                    {bands.map(({ minimumNoticeHours: hours, percent }, index) => (
                      <Text key={hours} style={styles.row}>{index === 0
                        ? `${hours} hours or more before start: ${percent}%`
                        : `${hours} to under ${bands[index - 1].minimumNoticeHours} hours before start: ${percent}%`}</Text>
                    ))}
                    <Text style={styles.row}>{`Under ${bands[bands.length - 1].minimumNoticeHours} hours before start: ${review.beforeStartPercent}%`}</Text>
                    <Text style={styles.row}>{`At or after start: ${review.atOrAfterStartPercent}%`}</Text>
                  </View>;
                })}
                {isFresh && !blocked && requiresCancellationConsent
                  ? <Text style={styles.notice}>The pharmacy still needs to confirm your booking.</Text> : null}
                {isFresh && !blocked && !policyUnavailable && policyOffers.length > 0
                  ? <CancellationPolicyConsent checked={policyAccepted} disabled={isReloading}
                      onToggle={() => {
                        if (liveOffers.current !== offers || isReloading || policyUnavailable) return;
                        recordedPolicy.current = recordedPolicy.current === offers ? null : offers;
                        setCancellationAcceptedFor(recordedPolicy.current);
                      }} /> : null}
                {primary.invoiceNotice ? <Text style={styles.notice}>{primary.invoiceNotice}</Text> : null}
                {primary.superNotice ? <Text style={styles.warning}>{primary.superNotice}</Text> : null}
                {primary.legalReviewNotice ? <Text style={styles.caption}>{primary.legalReviewNotice}</Text> : null}

                {requiresAcceptance ? (
                  <ScalePressable
                    static
                    pressBg
                    haptic="selection"
                    onPress={() => setAccepted((value) => !value)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: accepted }}
                    accessibilityLabel={acceptanceLabel}
                    style={styles.checkboxRow}
                  >
                    {accepted ? <SquareCheck size={22} color={colors.accentStrong} strokeWidth={2} /> : <Square size={22} color={colors.textSecondary} strokeWidth={2} />}
                    <Text style={styles.checkboxLabel}>{acceptanceLabel}</Text>
                  </ScalePressable>
                ) : null}

                {contractor ? (
                  <ScalePressable
                    static
                    pressBg
                    haptic="selection"
                    onPress={() => setContractorConfirmed((value) => !value)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: contractorConfirmed }}
                    accessibilityLabel="I confirm the parties intend the independent-services arrangement described above. I understand an ABN alone does not determine legal contractor status."
                    style={styles.checkboxRow}
                  >
                    {contractorConfirmed ? <SquareCheck size={22} color={colors.accentStrong} strokeWidth={2} /> : <Square size={22} color={colors.textSecondary} strokeWidth={2} />}
                    <Text style={styles.checkboxLabel}>I confirm the parties intend the independent-services arrangement described above. I understand an ABN alone does not determine legal contractor status.</Text>
                  </ScalePressable>
                ) : null}
              </>
            ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: space.md, gap: space.md },
  callout: { padding: space.md, borderRadius: radius.nested, borderCurve: 'continuous', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.subtleBg, gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  heading: { fontFamily: font.outfit.medium, fontSize: type.titleSmall.fontSize, lineHeight: type.titleSmall.lineHeight, color: colors.textPrimary, marginTop: space.xs },
  row: { fontFamily: font.inter.medium, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  notice: { fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, lineHeight: 21, color: colors.textSecondary },
  warning: { fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, lineHeight: 21, color: colors.status.amber.fg },
  error: { fontFamily: font.inter.medium, fontSize: type.bodyMedium.fontSize, lineHeight: 21, color: colors.status.red.fg },
  caption: { fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, lineHeight: 18, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  checkboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, minHeight: touch.min, paddingVertical: space.xs },
  checkboxLabel: { flex: 1, fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, lineHeight: 20, color: colors.textPrimary },
  footerRow: { flexDirection: 'row', gap: space.sm },
  actionBtn: { flex: 1 },
});
