import { type Dispatch, type SetStateAction } from 'react';
import { Alert, Box, ButtonBase, Chip, MenuItem, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { formatPharmacyShiftInstant, formatPharmacyWallMinute, type ShiftEscalationPlan } from '@chemisttasker/shared-core';
import { Check } from 'lucide-react';
import { StepSection } from './PostShiftDetailsStep';

type Setter<T> = Dispatch<SetStateAction<T>>;

type Props = {
  escalationPlan: ShiftEscalationPlan;
  setEscalationPlan: Setter<ShiftEscalationPlan>;
  isEmbedded: boolean;
  isDarkMode: boolean;
  visibility: string;
  setVisibility: Setter<string>;
  allowedVis: string[];
  canPostAnonymously: boolean;
  postAnonymously: boolean;
  setPostAnonymously: Setter<boolean>;
  showNotifyPharmacyStaff: boolean;
  showNotifyFavoriteStaff: boolean;
  showNotifyChainMembers: boolean;
  notifyPharmacyStaff: boolean;
  setNotifyPharmacyStaff: Setter<boolean>;
  notifyFavoriteStaff: boolean;
  setNotifyFavoriteStaff: Setter<boolean>;
  notifyChainMembers: boolean;
  setNotifyChainMembers: Setter<boolean>;
  escalationDates: Record<string, string>;
  wideningTimezone?: string | null;
  manualWallEdits: Readonly<Record<string, string>>;
  onEditManualTime: (tier: string, wall: string) => void;
  onDiscardManualEdits: () => void;
  manualEscalationProblem?: string;
  manualEscalationOutOfOrder?: boolean;
  automaticReviewPending?: boolean;
  editingWideningNotices?: boolean;
  noticeResetOnPharmacyMove?: boolean;
  draftNoticesReset?: boolean;
  setEscalationDates: Setter<Record<string, string>>;
  regionalChoices?: string[]; escalationRegion?: string; setEscalationRegion?: Setter<string>;
  proprietorMessage?: string | null;
};

/** Plain names for the audience levels, widest last. */
const AUDIENCE: Record<string, { label: string; hint: string }> = {
  FULL_PART_TIME: { label: 'Your pharmacy team', hint: 'Full-time and part-time staff at this pharmacy.' },
  LOCUM_CASUAL: { label: 'Your favourite staff', hint: 'Locums and casuals you have marked as favourites.' },
  OWNER_CHAIN: { label: 'Your other pharmacies', hint: 'Staff across the pharmacies you own.' },
  REGION: { label: 'Your selected region', hint: 'Current staff in the selected organization region, plus earlier audiences.' },
  ORG_CHAIN: { label: 'Your organisation', hint: 'Everyone in your organisation.' },
  PLATFORM: { label: 'Everyone on ChemistTasker', hint: 'All matching people on the platform.' },
};
const audience = (code: string) => AUDIENCE[code] ?? { label: code, hint: '' };
export const postingAudienceLabel = (code: string) => audience(code).label;
const AUTO_STEPS = [12, 24, 48];
type EscalationMode = 'auto' | 'custom' | 'off';
const offsetTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;
const wallMinute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export function wideningInstantMs(value: string | undefined) {
  if (!value || !offsetTime.test(value)) return null;
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  const instant = Date.parse(value);
  return Number.isFinite(instant) && Number.isFinite(day.getTime())
    && day.toISOString().slice(0, 10) === value.slice(0, 10) && Number(value.slice(11, 13)) < 24 ? instant : null;
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <Stack component="label" direction="row" alignItems="center" spacing={1.5}
      sx={{ minHeight: 52, px: 1.5, borderRadius: '12px', cursor: 'pointer', bgcolor: checked ? 'action.selected' : 'transparent' }}>
      <Box sx={{ flex: 1 }}>
        <Typography sx={{ fontSize: 14.5, fontWeight: 600 }}>{label}</Typography>
        {hint && <Typography variant="body2" color={checked ? "text.primary" : "text.secondary"}>{hint}</Typography>}
      </Box>
      <Switch checked={checked} onChange={(_, value) => onChange(value)} />
    </Stack>
  );
}

/** Visibility: one radio-card list for the first audience, optional later widening, then notifications. */
export default function PostShiftVisibilityStep({
  isEmbedded, visibility, setVisibility, allowedVis, canPostAnonymously, postAnonymously, setPostAnonymously,
  escalationPlan, setEscalationPlan,
  showNotifyPharmacyStaff, showNotifyFavoriteStaff, showNotifyChainMembers, notifyPharmacyStaff, setNotifyPharmacyStaff,
  notifyFavoriteStaff, setNotifyFavoriteStaff, notifyChainMembers, setNotifyChainMembers, escalationDates, setEscalationDates, automaticReviewPending = false,
  regionalChoices = [], escalationRegion = '', setEscalationRegion, proprietorMessage, wideningTimezone,
  manualWallEdits, onEditManualTime, onDiscardManualEdits, manualEscalationProblem, manualEscalationOutOfOrder,
  editingWideningNotices = false, noticeResetOnPharmacyMove = false, draftNoticesReset = false,
}: Props) {
  const startIdx = allowedVis.indexOf(visibility);
  const later = !isEmbedded && startIdx > -1 ? allowedVis.slice(startIdx + 1) : [];
  const notify = [
    showNotifyPharmacyStaff && { key: 'staff', label: 'Your pharmacy team', checked: notifyPharmacyStaff, set: setNotifyPharmacyStaff },
    showNotifyFavoriteStaff && { key: 'fav', label: 'Your favourite staff', checked: notifyFavoriteStaff, set: setNotifyFavoriteStaff },
    showNotifyChainMembers && { key: 'chain', label: visibility === 'REGION' ? 'Your owner group and selected regional staff' : 'Your chain members', checked: notifyChainMembers, set: setNotifyChainMembers },
  ].filter(Boolean) as { key: string; label: string; checked: boolean; set: Setter<boolean> }[];

  const { mode, everyHours: autoHours } = escalationPlan;
  const applyAuto = (hours: number) => {
    setEscalationPlan(current => ({ ...current, everyHours: hours }));
  };
  const chooseMode = (next: EscalationMode) => {
    if (next !== 'custom') onDiscardManualEdits();
    setEscalationPlan(current => ({ ...current, mode: next }));
    if (next === 'off') setEscalationDates({});
    if (next === 'auto') applyAuto(autoHours);
  };

  return (
    <Stack spacing={2.5}>
      {!isEmbedded && proprietorMessage && <Alert severity="warning">{proprietorMessage}</Alert>}
      {!isEmbedded && regionalChoices.length > 0 && <TextField select label="Organization region" value={escalationRegion}
        onChange={event => setEscalationRegion?.(event.target.value)} helperText="Choose the current region for regional publication or a later regional escalation. Current assignments are checked again when it goes live.">
        <MenuItem value="">Choose a region</MenuItem>
        {regionalChoices.map(region => <MenuItem key={region} value={region}>{region}</MenuItem>)}
      </TextField>}
      {isEmbedded ? (
        <StepSection title="Private booking" hint="Only the person you are booking sees this shift." >
          <Typography variant="body2" color="text.secondary">They get a request and can accept or decline it.</Typography>
        </StepSection>
      ) : (
        <StepSection title="Who sees it first?" hint="Start small if you like; you can open it to more people later.">
          <Stack role="radiogroup" aria-label="Who sees it first" spacing={1}>
            {allowedVis.map((code, index) => {
              const on = visibility === code;
              const { label, hint } = audience(code);
              return (
                <ButtonBase key={code} role="radio" aria-checked={on} onClick={() => setVisibility(code)}
                  sx={{
                    justifyContent: 'flex-start', textAlign: 'left', gap: 1.5, p: 1.5, minHeight: 60, borderRadius: '14px',
                    border: '1.5px solid', borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'transparent',
                    transition: 'border-color 160ms ease, background-color 160ms ease', '&:hover': { borderColor: 'primary.main' },
                    '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                  }}>
                  <Box aria-hidden sx={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700,
                    bgcolor: on ? 'primary.main' : 'action.hover', color: on ? 'primary.contrastText' : 'text.secondary',
                  }}>{on ? <Check size={16} /> : index + 1}</Box>
                  <Box sx={{ flex: 1 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{label}</Typography>
                    <Typography variant="body2" color={on ? "text.primary" : "text.secondary"}>{hint}</Typography>
                  </Box>
                </ButtonBase>
              );
            })}
          </Stack>
        </StepSection>
      )}

      {(later.length > 0 || automaticReviewPending || manualEscalationProblem) && (
        <StepSection title="Still not filled? Open it up later" hint="The audience widens one group at a time, and only while nobody has shown interest.">
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">Widening times use the pharmacy’s local time.</Typography>
            <ToggleButtonGroup exclusive fullWidth value={mode} aria-label="How to open it up"
              onChange={(_, next: EscalationMode | null) => next && chooseMode(next)}
              sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, minHeight: 44 } }}>
              <ToggleButton value="auto">Automatic</ToggleButton>
              <ToggleButton value="custom">Choose times</ToggleButton>
              <ToggleButton value="off">Don't widen</ToggleButton>
            </ToggleButtonGroup>

            {mode === 'auto' && (
              <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" gap={1}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>Next group every</Typography>
                {AUTO_STEPS.map(hours => (
                  <Chip key={hours} label={hours < 24 ? `${hours} hours` : hours === 24 ? '1 day' : `${hours / 24} days`}
                    color={autoHours === hours ? 'primary' : 'default'} variant={autoHours === hours ? 'filled' : 'outlined'}
                    onClick={() => applyAuto(hours)} sx={{ fontWeight: 600, minHeight: 36 }} />
                ))}
              </Stack>
            )}

            {mode !== 'off' && (
              <Box component="ol" aria-label="Who can see it, and when" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {[visibility, ...later].map((code, index, all) => {
                  const first = index === 0;
                  const when = escalationDates[code];
                  const instant = wideningInstantMs(when);
                  const originalWall = when && wallMinute.test(when) ? when : '';
                  const pendingWall = manualWallEdits[code];
                  const shownTime = when && instant !== null ? formatPharmacyShiftInstant(when, wideningTimezone) : null;
                  const inputWall = pendingWall ?? (when && instant !== null && wideningTimezone
                    ? formatPharmacyWallMinute(when, wideningTimezone) : originalWall);
                  const needsReview = when && instant === null;
                  const blockedEdit = pendingWall !== undefined;
                  const last = index === all.length - 1;
                  return (
                    <Box component="li" key={code} sx={{ display: 'grid', gridTemplateColumns: '28px 1fr', columnGap: 1.5 }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <Box aria-hidden sx={{
                          width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700,
                          bgcolor: first || when ? 'primary.main' : 'action.hover', color: first || when ? 'primary.contrastText' : 'text.secondary',
                        }}>{index + 1}</Box>
                        {!last && <Box sx={{ flex: 1, width: 2, minHeight: 24, bgcolor: 'divider', my: 0.5 }} />}
                      </Box>
                      <Box sx={{ pb: last ? 0 : 2, minWidth: 0 }}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1, sm: 2 }} alignItems={{ sm: 'center' }} justifyContent="space-between">
                          <Box>
                            <Typography sx={{ fontSize: 14.5, fontWeight: 700 }}>{audience(code).label}</Typography>
                            <Typography variant="body2" color="text.secondary">
                              {first ? 'As soon as you post' : blockedEdit || needsReview ? 'Check this widening time'
                                : when ? shownTime || 'Pharmacy local time unavailable' : automaticReviewPending && mode === 'auto' ? 'Calculated during Review' : 'Not scheduled'}
                            </Typography>
                          </Box>
                          {!first && mode === 'custom' && (
                            <Stack spacing={0.5} sx={{ width: { xs: '100%', sm: 250 } }}>
                              <TextField type="datetime-local" size="small" label="Opens" value={inputWall}
                                InputLabelProps={{ shrink: true }} error={blockedEdit || Boolean(needsReview)}
                                onChange={event => onEditManualTime(code, event.target.value)} />
                              {needsReview && originalWall && !blockedEdit && <ButtonBase sx={{ justifyContent: 'flex-start' }}
                                onClick={() => onEditManualTime(code, originalWall)}>Use this time</ButtonBase>}
                              {(blockedEdit || needsReview || (when && !shownTime)) && <ButtonBase sx={{ justifyContent: 'flex-start' }}
                                onClick={() => onEditManualTime(code, '')}>Clear time</ButtonBase>}
                            </Stack>
                          )}
                        </Stack>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
            {(manualEscalationProblem || manualEscalationOutOfOrder) && (
              <Typography role="alert" variant="body2" sx={{ color: 'error.main', fontWeight: 600 }}>
                {manualEscalationProblem || 'Each group should open after the one before it. Check the times above.'}
              </Typography>
            )}
          </Stack>
        </StepSection>
      )}

      {draftNoticesReset && <Alert severity="info">
        Changing pharmacy cleared your notice choices. Review who to notify for this pharmacy below.
      </Alert>}
      {noticeResetOnPharmacyMove && <Alert severity="info">
        Saving this shift at another pharmacy clears its saved notice choices. Edit it again to review choices for the new pharmacy.
      </Alert>}
      {(notify.length > 0 || canPostAnonymously) && (
        <StepSection title={editingWideningNotices ? 'Group notifications' : 'When it goes live'}>
          <Stack spacing={1}>
            {editingWideningNotices && <Typography variant="body2" color="text.secondary">
              These choices apply when a group first gets access. Changing a choice does not open the shift to anyone new.
            </Typography>}
            {notify.map(item => (
              <SwitchRow key={item.key} label={`Email and notify ${item.label.toLowerCase()}`}
                hint={!isEmbedded && !editingWideningNotices ? 'When this group can first see the shift.' : undefined}
                checked={item.checked} onChange={item.set} />
            ))}
            {canPostAnonymously && (
              <SwitchRow label="Hide the pharmacy name" hint="Only the pharmacy suburb is shown."
                checked={postAnonymously} onChange={setPostAnonymously} />
            )}
          </Stack>
        </StepSection>
      )}
    </Stack>
  );
}
