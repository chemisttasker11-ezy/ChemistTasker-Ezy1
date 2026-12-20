import { formatSlotLabel } from '@chemisttasker/shared-core';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Typography,
} from '@mui/material';
import type {
  ShiftOffer,
  ShiftOfferAcceptancePayload,
  ShiftEngagementTerms,
} from '@chemisttasker/shared-core';
import { requirementModeLabel } from '../../../../../features/offers/requirementPresentation';

type Props = {
  open: boolean;
  offers: ShiftOffer[];
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (payload: ShiftOfferAcceptancePayload) => Promise<void> | void;
  onOpenPaymentProfile?: () => void;
};

const termsFor = (offer: ShiftOffer): ShiftEngagementTerms | null =>
  (offer.engagementTermsPreview as ShiftEngagementTerms | null | undefined) ?? null;
const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

export default function ShiftEngagementTermsDialog({
  open,
  offers,
  loading = false,
  error = null,
  onClose,
  onConfirm,
  onOpenPaymentProfile,
}: Props) {
  const [accepted, setAccepted] = useState(false);
  const [contractorConfirmed, setContractorConfirmed] = useState(false);
  const [cancellationAcceptedFor, setCancellationAcceptedFor] = useState<ShiftOffer[] | null>(null);

  useEffect(() => {
    if (open) {
      setAccepted(false);
      setContractorConfirmed(false);
      setCancellationAcceptedFor(null);
    }
  }, [open, offers]);

  const terms = useMemo(
    () => offers.map(termsFor).filter(Boolean) as ShiftEngagementTerms[],
    [offers],
  );
  const primary = terms[0] ?? null;
  const blocked = terms.some((item) => item.blocked);
  const hasScheduleOverlap = terms.some((item) => item.scheduleOverlapWarning === true);
  const requiresAcceptance = terms.some((item) => item.acceptanceRequired);
  const cancellationTerms = terms.filter(item => item.cancellationPolicyConsentRequired === true);
  const requiresCancellationConsent = cancellationTerms.length > 0;
  const cancellationReviewAvailable = cancellationTerms.every(item =>
    Boolean(item.termsVersion && item.cancellationCompensation?.noticeBands.length));
  const cancellationAccepted = cancellationAcceptedFor === offers;
  const contractor = terms.some((item) => item.engagementKind === 'INDEPENDENT_CONTRACTOR');
  const recruitment = terms.some((item) => Boolean(item.recruitmentTerms));
  const occurrences = terms.flatMap((item) => item.occurrences ?? []);

  const canConfirm =
    !blocked
    && (!requiresAcceptance || accepted)
    && (!contractor || contractorConfirmed)
    && (!requiresCancellationConsent || (cancellationReviewAvailable && cancellationAccepted))
    && !loading;

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{recruitment ? 'Review vacancy offer' : 'Review shift engagement terms'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          {hasScheduleOverlap && <Alert severity="warning">This offer overlaps work already in your schedule. You can accept the offer without reserving the shift. Resolve the clash before the booking can be confirmed.</Alert>}
          {blocked && (
            <Alert
              severity="error"
              action={onOpenPaymentProfile ? (
                <Button color="inherit" size="small" onClick={onOpenPaymentProfile}>
                  Open private profile
                </Button>
              ) : undefined}
            >
              These terms cannot be accepted yet. Complete the required payment/onboarding details first.
            </Alert>
          )}

          {primary && !blocked && (
            <>
              <Stack direction="row" gap={1} flexWrap="wrap">
                {primary.paymentPreference && <Chip label={`Payment: ${primary.paymentPreference}`} />}
                {primary.settlementChannel && !recruitment && <Chip label={`Settlement: ${primary.settlementChannel}`} />}
                {primary.awardClassification && <Chip label={`Award: ${primary.awardClassification}`} />}
                {primary.payBasis && <Chip label={`Basis: ${primary.payBasis}`} />}
                <Chip
                  label={primary.engagementKind === 'INDEPENDENT_CONTRACTOR' ? 'Independent services' : 'Employee engagement'}
                  variant="outlined"
                />
              </Stack>

              {primary.facilitatorNotice && <Alert severity="info">{primary.facilitatorNotice}</Alert>}
              {primary.relationshipNotice && !recruitment && <Alert severity={contractor ? 'warning' : 'info'}>{primary.relationshipNotice}</Alert>}
              {primary.payrollSetupStatus === 'DEFERRED' && (
                <Alert
                  severity="warning"
                  action={onOpenPaymentProfile ? (
                    <Button color="inherit" size="small" onClick={onOpenPaymentProfile}>
                      Complete private profile
                    </Button>
                  ) : undefined}
                >
                  {primary.payrollSetupNotice || 'ChemistTasker Payroll setup is deferred. The shift can still be assigned and timesheeted.'}
                  {primary.payrollMissingFields?.length
                    ? ` Complete later: ${primary.payrollMissingFields.map((field) => field.replaceAll('_', ' ')).join(', ')}.`
                    : ''}
                  {' Your TFN and super identifiers remain private and are not shared with the pharmacy.'}
                </Alert>
              )}
              {primary.awardPayrollReviewRequired && (
                <Alert severity="warning">
                  Assignment can proceed, but ChemistTasker Payroll needs an Award/overtime review before activation.
                  {primary.awardPayrollReviewReasons?.length
                    ? ` ${primary.awardPayrollReviewReasons.join(' ')}`
                    : ''}
                </Alert>
              )}

              <Box>
                <Typography fontWeight={800} gutterBottom>{recruitment ? 'Vacancy details' : 'Agreed shift details'}</Typography>
                {recruitment && primary.relationshipNotice && <Alert severity="info">{primary.relationshipNotice}</Alert>}
                <Stack spacing={0.75}>
                  {occurrences.map((item, index) => (
                    <Box key={`${item.slotId ?? 'shift'}-${item.date}-${index}`}>
                      <Typography variant="body2">
                        {formatSlotLabel(item)}
                        {item.agreedRate ? ` · Final ${item.agreedRate}/hr` : ''}
                        {item.unpaidBreakMinutes !== undefined ? ` · Unpaid break: ${item.unpaidBreakMinutes} minutes` : ''}
                      </Typography>
                      {(item.awardFloorRate || item.ownerBonus || item.postedRate) && (
                        <Typography variant="caption" color="text.secondary">
                          {item.awardFloorRate ? `Award floor ${item.awardFloorRate}/hr` : ''}
                          {item.ownerBonus && Number(item.ownerBonus) > 0 ? ` + bonus ${item.ownerBonus}/hr` : ''}
                          {item.postedRate ? ` · posted/agreed input ${item.postedRate}/hr` : ''}
                        </Typography>
                      )}
                    </Box>
                  ))}
                </Stack>
              </Box>

              {offers.map((offer) => {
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
                return <Box key={`pay-review-${offer.id}`}>
                  <Typography component="h3" fontWeight={800}>{offers.length > 1 ? `Offer #${offer.id} · Pay summary` : 'Pay summary'}</Typography>
                  <Typography variant="body2">
                    {review.status === 'NOT_SCHEDULED' ? 'No shift total: this vacancy has no scheduled shift.' :
                      review.status === 'ESTIMATED' && review.scheduledBaseCents != null
                        ? `Estimated scheduled base pay (AUD): ${aud.format(review.scheduledBaseCents / 100)}`
                        : 'Estimated scheduled base pay is unavailable.'}
                  </Typography>
                  <Typography variant="body2">GST: {gst}</Typography>
                  {review.scheduledPaymentCents != null && <Typography variant="body2">Estimated shift payment: {aud.format(review.scheduledPaymentCents / 100)}</Typography>}
                  <Typography variant="body2">Super: {superPay}</Typography>
                  {review.status === 'ESTIMATED' && <Typography variant="caption" color="text.secondary">
                    Estimates use the quoted rates and scheduled time less unpaid breaks.
                    {payDetailsUnconfirmed && ' You can accept while confirming outstanding GST or super details with the pharmacy.'}
                  </Typography>}
                </Box>;
              })}

              {offers.map((offer) => {
                const review = termsFor(offer)?.cancellationCompensation;
                if (!review?.noticeBands.length) return null;
                const bands = review.noticeBands;
                return <Box key={`cancellation-review-${offer.id}`}>
                  <Typography component="h3" fontWeight={800}>{offers.length > 1 ? `Offer #${offer.id} · Cancellation pay` : 'Cancellation pay'}</Typography>
                  <Typography variant="body2">If the pharmacy cancels a confirmed shift and cancellation pay applies, it is based on your agreed pay for the cancelled work. This is separate from platform booking fees.</Typography>
                  {bands.map(({ minimumNoticeHours: hours, percent }, index) => (
                    <Typography key={hours} variant="body2">{index === 0
                      ? `${hours} hours or more before start: ${percent}%`
                      : `${hours} to under ${bands[index - 1].minimumNoticeHours} hours before start: ${percent}%`}</Typography>
                  ))}
                  <Typography variant="body2">{`Under ${bands[bands.length - 1].minimumNoticeHours} hours before start: ${review.beforeStartPercent}%`}</Typography>
                  <Typography variant="body2">{`At or after start: ${review.atOrAfterStartPercent}%`}</Typography>
                </Box>;
              })}

              {offers.map(offer => { const item = termsFor(offer); return item?.requirements?.length ? <Alert severity="info" key={`requirements-${offer.id}`}>
                <Typography fontWeight={700}>Offer #{offer.id} · Booking requirements version {item.requirementsVersion}</Typography>
                {item.requirements.map(requirement => <Typography key={requirement.code} variant="body2">
                  {requirement.label} · {requirementModeLabel[requirement.mode]}
                </Typography>)}
                <Typography variant="body2">Accepting acknowledges these conditions. Missing evidence can be completed in your profile before the pharmacy’s final confirmation. You can review updated requirements or decline the offer from Offers.</Typography>
              </Alert> : null; })}
              {primary.invoiceNotice && <Alert severity="info">{primary.invoiceNotice}</Alert>}
              {primary.superNotice && <Alert severity="warning">{primary.superNotice}</Alert>}
              {primary.legalReviewNotice && (
                <Typography variant="caption" color="text.secondary">
                  {primary.legalReviewNotice}
                </Typography>
              )}

              {requiresAcceptance && (
                <FormControlLabel
                  control={<Checkbox checked={accepted} onChange={(_, value) => setAccepted(value)} />}
                  label={recruitment ? 'I have reviewed and accept these vacancy terms and advertised pay.'
                    : 'I have reviewed and accept the shift engagement terms, dates and agreed rates above.'}
                />
              )}

              {requiresCancellationConsent && <Typography variant="body2">The pharmacy still needs to confirm your booking.</Typography>}
              {requiresCancellationConsent && (cancellationReviewAvailable
                ? <FormControlLabel
                    control={<Checkbox checked={cancellationAccepted} disabled={loading}
                      onChange={(_, checked) => setCancellationAcceptedFor(checked ? offers : null)} />}
                    label="I have reviewed and agree to the cancellation policy above."
                  />
                : <Alert severity="error">We couldn’t verify the cancellation policy. Close this review and reopen the offer to try again.</Alert>)}

              {contractor && (
                <FormControlLabel
                  control={(
                    <Checkbox
                      checked={contractorConfirmed}
                      onChange={(_, value) => setContractorConfirmed(value)}
                    />
                  )}
                  label="I confirm the parties intend the independent-services arrangement described above. I understand an ABN alone does not determine legal contractor status."
                />
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={loading}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!canConfirm}
          onClick={() => onConfirm({
            engagementTermsAccepted: requiresAcceptance ? accepted : undefined,
            independentContractorStatusConfirmed: contractor ? contractorConfirmed : undefined,
            ...(requiresCancellationConsent && cancellationAccepted ? { cancellationPolicyAccepted: true } : {}),
          })}
        >
          {loading ? (requiresCancellationConsent ? 'Accepting…' : 'Confirming…')
            : (requiresCancellationConsent || hasScheduleOverlap) ? 'Accept offer'
              : recruitment ? 'Accept & confirm vacancy' : 'Accept & confirm shift'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
