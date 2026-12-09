import { ApiError, finance, worksheetCsvRows, type FinanceWorksheet } from '@chemisttasker/shared-core';
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { Download } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import SectionCard from '../../components/ui/SectionCard';
import { formatDay } from '../dashboard/sidebar/Invoices/invoiceParts';
import { dollars, downloadCsv, today } from './helpers';

type Basis = FinanceWorksheet['basis'];
type FieldError = { field: 'start' | 'end'; text: string };
type Failure = 'unavailable' | 'invalid-period' | 'restricted';
const basisLabel: Record<Basis, string> = { cash: 'Cash: payments received', accrual: 'Accrual: invoices issued' };
const errors: Record<Failure, string> = {
  unavailable: "Couldn't calculate the worksheet. Your dates and GST basis are unchanged.",
  'invalid-period': 'Check your dates and GST basis. The reporting period can’t exceed 366 days.',
  restricted: 'This account does not have access to calculate a GST worksheet. If you think this is a mistake, contact the pharmacy’s owner or admin.',
};
const captions = [
  ['G1 · Total sales', 'G1'],
  ['1A · GST on sales', '1A'],
  ['1B · GST credits (estimate)', '1B'],
  ['GST to pay or refund (estimate)', 'estimated_gst_net'],
] as const;

function defaultPeriod() {
  const end = today();
  const firstYear = Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) < 7 ? 1 : 0);
  return { start: `${firstYear}-07-01`, end };
}

export default function GstWorksheet() {
  const [dates, setDates] = useState(defaultPeriod);
  const [basis, setBasis] = useState<Basis>('cash');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [invalid, setInvalid] = useState<FieldError | null>(null);
  const [worksheet, setWorksheet] = useState<FinanceWorksheet | null>(null);
  const request = useRef(0);
  const running = useRef(false);
  const startInput = useRef<HTMLInputElement>(null);
  const endInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { request.current += 1; }, []);

  const clearResult = () => {
    request.current += 1;
    setWorksheet(null);
    setFailure(value => value === 'restricted' ? value : null);
    setInvalid(null);
  };

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || failure === 'restricted') return;
    const { start, end } = dates;
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    let issue: FieldError | null = null;
    if (!datePattern.test(start)) issue = { field: 'start', text: 'Enter a start date.' };
    else if (!datePattern.test(end)) issue = { field: 'end', text: 'Enter an end date.' };
    else if (end < start) issue = { field: 'end', text: 'End date must be on or after the start date.' };
    if (issue) {
      setInvalid(issue);
      (issue.field === 'start' ? startInput : endInput).current?.focus();
      return;
    }

    const id = ++request.current;
    running.current = true;
    setPending(true);
    setInvalid(null);
    setFailure(null);
    setWorksheet(null);
    try {
      const result = await finance.worksheet(start, end, basis);
      if (request.current !== id) return;
      // Do not show or export a result for a different period, basis or malformed amount.
      if (result?.start !== start || result.end !== end || result.basis !== basis
        || !captions.every(([, key]) => typeof result[key] === 'string' && result[key].trim() && Number.isFinite(Number(result[key])))
        || !Array.isArray(result.expenses_needing_evidence) || !Array.isArray(result.warnings)
        || !Number.isInteger(result.excluded_legacy_invoice_count)) {
        setFailure('unavailable');
        return;
      }
      setWorksheet(result);
    } catch (error) {
      if (request.current === id) {
        setFailure(error instanceof ApiError && error.status === 403 ? 'restricted'
          : error instanceof ApiError && error.status === 400 ? 'invalid-period' : 'unavailable');
      }
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  const periodLabel = dates.start && dates.end && dates.start <= dates.end
    ? `${formatDay(dates.start)} to ${formatDay(dates.end)}` : undefined;
  return <Stack spacing={2}>
    <SectionCard dense title="Choose a reporting period" subtitle={periodLabel}>
      <Stack component="form" noValidate onSubmit={calculate} spacing={1.5}>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: '1fr 1fr 1.4fr auto' }, alignItems: 'start' }}>
          <TextField id="gst-period-start" type="date" label="Period start" size="small" InputLabelProps={{ shrink: true }}
            inputRef={startInput} FormHelperTextProps={{ role: 'alert' }} value={dates.start} error={invalid?.field === 'start'} helperText={invalid?.field === 'start' ? invalid.text : undefined}
            onChange={event => { setDates({ ...dates, start: event.target.value }); clearResult(); }} />
          <TextField id="gst-period-end" type="date" label="Period end" size="small" InputLabelProps={{ shrink: true }}
            inputRef={endInput} FormHelperTextProps={{ role: 'alert' }} value={dates.end} error={invalid?.field === 'end'} helperText={invalid?.field === 'end' ? invalid.text : undefined}
            onChange={event => { setDates({ ...dates, end: event.target.value }); clearResult(); }} />
          <TextField id="gst-basis" select label="GST basis" size="small" value={basis}
            onChange={event => { setBasis(event.target.value as Basis); clearResult(); }}>
            <MenuItem value="cash">{basisLabel.cash}</MenuItem><MenuItem value="accrual">{basisLabel.accrual}</MenuItem>
          </TextField>
          <Button type="submit" variant="contained" disabled={pending || failure === 'restricted'} startIcon={pending ? <CircularProgress size={15} color="inherit" /> : undefined}
            sx={{ minHeight: 44 }}>
            {pending ? 'Calculating…' : failure === 'unavailable' ? 'Try calculation again' : 'Calculate'}
          </Button>
        </Box>
        {failure && <Alert severity="error" role="alert">{errors[failure]}</Alert>}
        <Typography role="status" sx={{ color: 'var(--ct-text-secondary)', fontSize: 13, '&:empty': { display: 'none' } }}>
          {pending ? 'Calculating the worksheet.' : worksheet ? 'Worksheet estimate is ready below.' : ''}
        </Typography>
        <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13 }}>
          Estimate only. This is not a full BAS or tax advice, and nothing is lodged. Older invoices and unsupported adjustments are left out.
        </Typography>
      </Stack>
    </SectionCard>
    {worksheet && <SectionCard dense title="Worksheet estimate" subtitle={`${formatDay(worksheet.start)} to ${formatDay(worksheet.end)} · ${basisLabel[worksheet.basis]}`}>
      <Stack spacing={1.5}>
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', rowGap: 1, columnGap: 2, maxWidth: 520 }}>
          {captions.map(([label, key]) => <Box key={key} sx={{ display: 'contents' }}>
            <Typography component="dt" sx={{ color: 'var(--ct-text-secondary)', fontSize: 14, fontWeight: key === 'estimated_gst_net' ? 600 : undefined }}>{label}</Typography>
            <Typography component="dd" sx={{ m: 0, textAlign: 'right', color: 'var(--ct-text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{dollars(worksheet[key])}</Typography>
          </Box>)}
        </Box>
        <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13 }}>
          Older invoices left out: {worksheet.excluded_legacy_invoice_count}. Expenses to check for receipts: {worksheet.expenses_needing_evidence.length || 'none'}. These checks don’t mean the period is ready to lodge.
        </Typography>
        {worksheet.warnings.length > 0 && <Box component="ul" sx={{ m: 0, pl: 2.5, color: 'var(--ct-text-secondary)', fontSize: 13 }}>
          {worksheet.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
        </Box>}
        <Button variant="outlined" startIcon={<Download size={15} />} sx={{ alignSelf: 'flex-start', minHeight: 44 }}
          onClick={() => downloadCsv('gst-worksheet-DRAFT.csv', worksheetCsvRows(worksheet))}>Download worksheet (CSV)</Button>
      </Stack>
    </SectionCard>}
  </Stack>;
}
