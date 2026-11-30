import { Button } from '@mui/material';
import { Link } from 'react-router-dom';
import { cancellationBoardPath } from './links';

export default function CancellationLink({ pharmacyId, workerId }: { pharmacyId?: number; workerId?: number }) {
  return <Button component={Link} to={cancellationBoardPath({ pharmacy_id: pharmacyId, worker_id: workerId })}>Review cancellations and incidents</Button>;
}
