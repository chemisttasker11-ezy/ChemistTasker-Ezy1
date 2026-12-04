import { getOwnedPharmacyIds, type Shift } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'expo-router';
import { Button } from 'react-native-paper';

export default function CancellationLink({ pharmacyId, workerId }: { pharmacyId?: number; workerId?: number }) {
  const router = useRouter();
  const query = new URLSearchParams();
  if (pharmacyId) query.set('pharmacy_id', String(pharmacyId));
  if (workerId) query.set('worker_id', String(workerId));
  return <Button onPress={() => router.push(`/booking-cancellations${query.size ? `?${query}` : ''}` as any)}>Review cancellations and incidents</Button>;
}

export function ShiftNoShowLink({ shift }: { shift: Shift }) {
  const { user } = useAuth();
  const router = useRouter();
  const pharmacy = shift.pharmacyDetail?.id ?? shift.pharmacyId ?? shift.pharmacy;
  if (user?.role !== 'OWNER' || typeof pharmacy !== 'number' || !Number.isSafeInteger(pharmacy)
    || !Number.isSafeInteger(shift.id) || shift.id <= 0 || !getOwnedPharmacyIds(user).includes(pharmacy)) return null;
  const query = new URLSearchParams({ pharmacy_id: String(pharmacy), shift_id: String(shift.id), intent: 'report_no_show' });
  return <Button onPress={() => router.push(`/booking-cancellations?${query}` as any)}>Report a no-show</Button>;
}
