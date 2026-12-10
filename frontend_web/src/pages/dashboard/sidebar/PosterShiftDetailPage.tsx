import { Link as RouterLink, useParams, useResolvedPath } from 'react-router-dom';
import { Button } from '@mui/material';
import { ArrowLeft } from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import ActiveShiftsPage from './ActiveShiftsPage';
import { UnavailableShiftDetail } from './ActiveShiftsPage/ActiveShiftsList';

export default function PosterShiftDetailPage() {
  const { id, pharmacyId } = useParams<{ id: string; pharmacyId: string }>();
  const shiftId = id && /^[1-9]\d*$/.test(id) ? Number(id) : NaN;
  const { workspace, selectedPharmacyId } = useWorkspace();
  const centre = useResolvedPath('../../shift-center/active', { relative: 'path' });
  const search = new URLSearchParams();
  if (workspace === 'internal') {
    search.set('workspace', workspace);
    if (selectedPharmacyId != null) search.set('pharmacy_id', String(selectedPharmacyId));
  }

  return (
    <>
      <PageHeader title="Shift details" actions={
        <Button component={RouterLink} to={{ pathname: centre.pathname, search: search.toString() }}
          startIcon={<ArrowLeft size={18} />} sx={{ minHeight: 44 }}>
          Back to Shift Centre
        </Button>
      } />
      {Number.isSafeInteger(shiftId)
        ? <ActiveShiftsPage key={`${pharmacyId ?? 'own'}:${shiftId}`} shiftId={shiftId} title="Shift management" />
        : <UnavailableShiftDetail />}
    </>
  );
}
