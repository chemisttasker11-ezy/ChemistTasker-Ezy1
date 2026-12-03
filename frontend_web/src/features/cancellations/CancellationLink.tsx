import { Button } from '@mui/material';
import { getOwnedPharmacyIds, type Shift } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { Link } from 'react-router-dom';
import { cancellationBoardPath, positiveId } from './links';

export default function CancellationLink({ pharmacyId, workerId }: { pharmacyId?: number; workerId?: number }) {
  return <Button component={Link} to={cancellationBoardPath({ pharmacy_id: pharmacyId, worker_id: workerId })}>Review cancellations and incidents</Button>;
}

export function ShiftNoShowLink({ shift }: { shift: Shift }) {
  const { user } = useAuth();
  const pharmacyId = shift.pharmacyDetail?.id ?? shift.pharmacyId ?? shift.pharmacy;
  if (user?.role !== 'OWNER' || !positiveId(shift.id) || !positiveId(pharmacyId)
    || !getOwnedPharmacyIds(user).includes(pharmacyId)) return null;
  return <Button component={Link} to={cancellationBoardPath({
    pharmacy_id: pharmacyId, shift_id: shift.id, intent: 'report_no_show',
  })}>Report a no-show</Button>;
}
