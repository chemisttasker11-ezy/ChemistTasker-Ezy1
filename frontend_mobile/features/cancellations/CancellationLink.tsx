import { useRouter } from 'expo-router';
import { Button } from 'react-native-paper';

export default function CancellationLink({ pharmacyId, workerId }: { pharmacyId?: number; workerId?: number }) {
  const router = useRouter();
  const query = new URLSearchParams();
  if (pharmacyId) query.set('pharmacy_id', String(pharmacyId));
  if (workerId) query.set('worker_id', String(workerId));
  return <Button onPress={() => router.push(`/booking-cancellations${query.size ? `?${query}` : ''}` as any)}>Review cancellations and incidents</Button>;
}
