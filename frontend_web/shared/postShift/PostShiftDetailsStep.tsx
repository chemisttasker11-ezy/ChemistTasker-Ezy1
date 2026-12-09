import type { SupportEntry } from '@chemisttasker/shared-core';
import { ShiftContextFields } from '../PharmacyProfileFields';
import { useId, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { BedDouble, Car, Siren } from 'lucide-react';
import { RoleTile } from '../RoleTile';
import type { PharmacyOption, ShiftDescriptionTemplate } from './helpers';

type Setter<T> = Dispatch<SetStateAction<T>>;

type Props = {
  isDarkMode: boolean;
  isEmbedded: boolean;
  pharmacies: PharmacyOption[];
  pharmaciesLoading?: boolean;
  pharmacyId: number | '';
  setPharmacyId: Setter<number | ''>;
  scopedPharmacyId: number | null;
  roleNeeded: string;
  setRoleNeeded: Setter<string>;
  roleLocked?: boolean;
  employmentType: string;
  showCasualChoice?: boolean;
  setEmploymentType: Setter<string>;
  descriptionTemplateLoading: boolean;
  descriptionTemplate: ShiftDescriptionTemplate | null;
  descriptionTemplateSaving: boolean;
  descriptionTemplateError: string;
  descriptionTemplateDeleting: boolean;
  retryDescriptionTemplate: () => void;
  handleDeleteDescriptionTemplate: (templateId: number) => Promise<void>;
  handleUseDescriptionTemplate: () => void;
  handleSaveDescriptionTemplate: () => void | Promise<void>;
  description: string;
  setDescription: Setter<string>;
  hasTravel: boolean;
  setHasTravel: Setter<boolean>;
  hasAccommodation: boolean;
  setHasAccommodation: Setter<boolean>;
  isUrgent: boolean;
  setIsUrgent: Setter<boolean>;
  workloadTags: string[];
  setWorkloadTags: Setter<string[]>;
  supportOnShift: SupportEntry[];
  setSupportOnShift: Setter<SupportEntry[]>;
};

const ROLES = [
  { value: 'PHARMACIST', label: 'Pharmacist' },
  { value: 'INTERN', label: 'Intern pharmacist' },
  { value: 'TECHNICIAN', label: 'Dispensary technician' },
  { value: 'ASSISTANT', label: 'Assistant' },
  { value: 'STUDENT', label: 'Pharmacy student' },
  { value: 'EXPLORER', label: 'New to pharmacy' },
];

export const sectionTitleSx = { fontSize: 16, fontWeight: 700, color: 'text.primary' } as const;

export function StepSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '16px', p: { xs: 2, sm: 2.5 }, bgcolor: 'background.paper' }}>
      <Typography component="h3" sx={sectionTitleSx}>{title}</Typography>
      {hint && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{hint}</Typography>}
      <Box sx={{ mt: 2 }}>{children}</Box>
    </Box>
  );
}

/** Details: who you need first, then what the shift involves, then extras. */
export default function PostShiftDetailsStep({
  pharmacies, pharmaciesLoading = false, pharmacyId, setPharmacyId, scopedPharmacyId, roleNeeded, setRoleNeeded, roleLocked, employmentType, showCasualChoice, setEmploymentType,
  descriptionTemplateLoading, descriptionTemplate, descriptionTemplateSaving, descriptionTemplateError, descriptionTemplateDeleting,
  retryDescriptionTemplate, handleDeleteDescriptionTemplate, handleUseDescriptionTemplate,
  handleSaveDescriptionTemplate, description, setDescription, hasTravel, setHasTravel, hasAccommodation,
  setHasAccommodation, isUrgent, setIsUrgent, workloadTags, setWorkloadTags, supportOnShift, setSupportOnShift,
}: Props) {
  const pharmacySelectId = useId();
  const [deleteTarget, setDeleteTarget] = useState<ShiftDescriptionTemplate | null>(null);
  const confirmDelete = Boolean(deleteTarget && descriptionTemplate === deleteTarget && !descriptionTemplateLoading && !descriptionTemplateSaving);
  const pharmacyName = pharmacies.find(pharmacy => pharmacy.id === pharmacyId)?.name;
  const singlePharmacy = scopedPharmacyId != null || pharmacies.length === 1;
  const roleChoiceDisabled = pharmaciesLoading || pharmacies.length === 0;
  const extras = [
    { key: 'travel', label: 'Travel allowance', hint: 'You cover travel costs.', icon: <Car size={20} />, on: hasTravel, set: setHasTravel },
    { key: 'stay', label: 'Accommodation provided', hint: 'You arrange somewhere to stay.', icon: <BedDouble size={20} />, on: hasAccommodation, set: setHasAccommodation },
  ];

  return (
    <Stack spacing={2.5}>
      <StepSection title="Who do you need?">
        <Stack spacing={2.5}>
          {roleChoiceDisabled ? (
            <Typography role={pharmaciesLoading ? 'status' : undefined} variant="body2" color="text.secondary">
              {pharmaciesLoading ? 'Loading pharmacies…' : 'No pharmacy is available for this shift.'}
            </Typography>
          ) : singlePharmacy ? (
            <Typography variant="body2" color="text.secondary">
              Pharmacy: <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>{pharmacyName || 'Loading…'}</Box>
            </Typography>
          ) : (
            <TextField id={pharmacySelectId} select fullWidth size="small" label="Pharmacy" required value={pharmacyId}
              slotProps={{ select: {
                SelectDisplayProps: {
                  'aria-labelledby': `${pharmacySelectId}-label`,
                  'aria-describedby': pharmacyName ? `${pharmacySelectId}-selected` : undefined,
                },
                ...(pharmacyName ? { renderValue: () => <span id={`${pharmacySelectId}-selected`}>{pharmacyName}</span> } : {}),
              } }}
              onChange={event => setPharmacyId(Number(event.target.value))}>
              {pharmacies.map(pharmacy => <MenuItem key={pharmacy.id} value={pharmacy.id}>{pharmacy.name}</MenuItem>)}
            </TextField>
          )}

          {roleLocked ? (
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Role: {ROLES.find(role => role.value === roleNeeded)?.label ?? roleNeeded}
              </Typography>
              <Typography variant="body2" color="text.secondary">To advertise a different role, create a new post.</Typography>
            </Box>
          ) : <Box role="radiogroup" aria-label="Role needed"
            sx={{
              display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, 1fr)' }, gap: 1,
              '@media (max-width: 360px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
            }}>
            {ROLES.map(role => {
              const on = roleNeeded === role.value;
              return (
                <ButtonBase key={role.value} role="radio" aria-checked={on} disabled={roleChoiceDisabled}
                  onClick={() => { if (!roleChoiceDisabled) setRoleNeeded(role.value); }}
                  sx={{
                    justifyContent: 'flex-start', gap: 1.25, p: 1.25, minHeight: 60, borderRadius: '14px', textAlign: 'left',
                    border: '1.5px solid', borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'transparent',
                    transition: 'border-color 160ms ease, background-color 160ms ease',
                    '&:hover': { borderColor: 'primary.main' },
                    '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                  }}>
                  <RoleTile role={role.label} size={36} />
                  <Typography sx={{ fontSize: 14.5, fontWeight: on ? 700 : 500, lineHeight: 1.25 }}>{role.label}</Typography>
                </ButtonBase>
              );
            })}
          </Box>}

          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>Type of work</Typography>
            <ToggleButtonGroup exclusive value={employmentType} onChange={(_, next) => next && setEmploymentType(next)}
              aria-label="Type of work" sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, minHeight: 44, px: 2 } }}>
              <ToggleButton value="LOCUM">{roleNeeded === 'PHARMACIST' || showCasualChoice ? 'Locum' : 'Casual'}</ToggleButton>
              {showCasualChoice && <ToggleButton value="CASUAL">Casual</ToggleButton>}
              <ToggleButton value="PART_TIME">Part-time</ToggleButton>
              <ToggleButton value="FULL_TIME">Full-time</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        </Stack>
      </StepSection>

      <StepSection title="About the shift" hint="What should the person know before they apply?">
        <TextField multiline minRows={4} fullWidth value={description} onChange={event => setDescription(event.target.value)}
          label="Description" placeholder="For example: busy community pharmacy, two dispensary technicians, Webster packs on Tuesdays." />
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} sx={{ mt: 1 }}>
          {descriptionTemplate?.description && (
            <Button size="small" onClick={handleUseDescriptionTemplate} disabled={descriptionTemplateSaving}
              sx={{ textTransform: 'none', fontWeight: 600, minHeight: 44 }}>
              Use saved description
            </Button>
          )}
          <Button size="small" onClick={handleSaveDescriptionTemplate}
            disabled={descriptionTemplateLoading || descriptionTemplateSaving || !!descriptionTemplateError || !pharmacyId || !roleNeeded || !description.trim()}
            sx={{ textTransform: 'none', fontWeight: 600, minHeight: 44 }}>
            {descriptionTemplateSaving && !descriptionTemplateDeleting ? 'Saving…' : 'Save for future shifts'}
          </Button>
          {descriptionTemplate && <Button size="small" color="error" disabled={descriptionTemplateSaving}
            onClick={() => setDeleteTarget(descriptionTemplate)}
            sx={{ textTransform: 'none', minHeight: 44 }}>
            {descriptionTemplateDeleting ? 'Deleting…' : 'Delete saved description'}
          </Button>}
        </Stack>
        {descriptionTemplateLoading && <Typography role="status" variant="body2" color="text.secondary">Loading saved description…</Typography>}
        {descriptionTemplateError && <Alert severity="error" sx={{ mt: 1 }}
          action={<Button size="small" onClick={retryDescriptionTemplate} sx={{ minHeight: 44 }}>Retry</Button>}>
          {descriptionTemplateError} Your current description has been kept.
        </Alert>}
        <Dialog open={confirmDelete} onClose={() => setDeleteTarget(null)} aria-labelledby="delete-description-title" aria-describedby="delete-description-detail">
          <DialogTitle id="delete-description-title">Delete saved description?</DialogTitle>
          <DialogContent><DialogContentText id="delete-description-detail">
            This removes the reusable description for this pharmacy and role. Your current shift description and published shifts will not change.
          </DialogContentText></DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button color="error" onClick={() => {
              if (!confirmDelete || !deleteTarget) return;
              const id = deleteTarget.id;
              setDeleteTarget(null);
              void handleDeleteDescriptionTemplate(id);
            }}>Delete template</Button>
          </DialogActions>
        </Dialog>
      </StepSection>

      <StepSection title="On the day" hint="Optional. Helps people judge the workload before they apply.">
        <ShiftContextFields workload={workloadTags} support={supportOnShift}
          onWorkloadChange={setWorkloadTags} onSupportChange={setSupportOnShift} />
      </StepSection>

      <StepSection title="Extras">
        <Stack spacing={1}>
          {extras.map(extra => (
            <Stack key={extra.key} component="label" direction="row" alignItems="center" spacing={1.5}
              sx={{ minHeight: 52, px: 1.5, borderRadius: '12px', cursor: 'pointer', bgcolor: extra.on ? 'action.selected' : 'transparent' }}>
              <Box sx={{ color: 'text.secondary', display: 'flex' }}>{extra.icon}</Box>
              <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontSize: 14.5, fontWeight: 600 }}>{extra.label}</Typography>
                <Typography variant="body2" color="text.secondary">{extra.hint}</Typography>
              </Box>
              <Switch checked={extra.on} onChange={(_, checked) => extra.set(checked)} />
            </Stack>
          ))}
          <Stack component="label" direction="row" alignItems="center" spacing={1.5}
            sx={{
              minHeight: 52, px: 1.5, borderRadius: '12px', cursor: 'pointer', border: '1px solid',
              borderColor: isUrgent ? 'var(--ct-status-red-fg, #B42318)' : 'transparent',
              bgcolor: isUrgent ? 'var(--ct-status-red-bg, #FDECEA)' : 'transparent',
            }}>
            <Box sx={{ color: isUrgent ? 'var(--ct-status-red-fg, #B42318)' : 'text.secondary', display: 'flex' }}><Siren size={20} /></Box>
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontSize: 14.5, fontWeight: 600 }}>Urgent</Typography>
              <Typography variant="body2" color="text.secondary">Shows an Urgent label so the shift stands out.</Typography>
            </Box>
            <Switch checked={isUrgent} color="error" onChange={(_, checked) => setIsUrgent(checked)} />
          </Stack>
        </Stack>
      </StepSection>
    </Stack>
  );
}
