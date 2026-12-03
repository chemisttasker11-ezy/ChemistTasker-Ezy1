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
import { CancellationPayTerms } from '../../../../../features/shifts/CancellationPayTerms';
import { dollars } from '../../../../finance/helpers';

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

  useEffect(() => {
    if (open) {
      setAccepted(false);
      setContractorConfirmed(false);
    }
  }, [open, offers]);

  const terms = useMemo(
    () => offers.map(termsFor).filter(Boolean) as ShiftEngagementTerms[],
    [offers],
  );
  const primary = terms[0] ?? null;
  const blocked = terms.some((item) => item.blocked);
  const requiresAcceptance = terms.some((item) => item.acceptanceRequired);
  const contractor = terms.some((item) => item.engagementKind === 'INDEPENDENT_CONTRACTOR');
  const recruitment = terms.some((item) => Boolean(item.recruitmentTerms));
  const occurrences = terms.flatMap((item) => item.occurrences ?? []);

  const canConfirm =
    !blocked
    && (!requiresAcceptance || accepted)
    && (!contractor || contractorConfirmed)
    && !loading;

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{recruitment ? 'Review vacancy offer' : 'Review shift engagement terms'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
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
                        {item.date} · {item.startTime}–{item.endTime}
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

              {offers.map(offer => {
                const pay = termsFor(offer)?.payPreview;
                if (!pay) return null;
                return <Stack spacing={0.25} key={`pay-${offer.id}`}>
                  <Typography fontWeight={800}>{offers.length > 1 ? `Offer #${offer.id} · Scheduled pay` : 'Scheduled pay'}</Typography>
                  <Typography variant="body2">GST: {dollars(pay.gst)}</Typography>
                  <Typography variant="body2">Total for the shift before separate super: {dollars(pay.total)}</Typography>
                  <Typography variant="body2">Super: {pay.superReviewRequired ? 'Pharmacy to review separately'
                    : pay.superPercent && Number(pay.superPercent) > 0 ? `${Number(pay.superPercent)}% shown on the post` : 'Handled separately through payroll'}</Typography>
                </Stack>;
              })}

              {offers.map(offer => { const item = termsFor(offer); return item?.requirements?.length ? <Alert severity="info" key={`requirements-${offer.id}`}>
                <Typography fontWeight={700}>Offer #{offer.id} · Booking requirements version {item.requirementsVersion}</Typography>
                {item.requirements.map(requirement => <Typography key={requirement.code} variant="body2">
                  {requirement.label} · {requirementModeLabel[requirement.mode]}
                </Typography>)}
                <Typography variant="body2">Accepting acknowledges these conditions. Missing evidence can be completed in your profile before the pharmacy’s final confirmation. You can review updated requirements or decline the offer from Offers.</Typography>
              </Alert> : null; })}
              {primary.invoiceNotice && <Alert severity="info">{primary.invoiceNotice}</Alert>}
              {primary.cancellationPolicy && <CancellationPayTerms policy={primary.cancellationPolicy} />}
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
          })}
        >
          {loading ? 'Confirming…' : recruitment ? 'Accept & confirm vacancy' : 'Accept & confirm shift'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
