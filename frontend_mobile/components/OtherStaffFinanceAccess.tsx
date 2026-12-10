import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { FinanceAccess } from '@/components/FinanceAccess';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';

/** Never carry a finance screen or pending form between Other Staff sessions. */
function CurrentOtherStaff({ children }: { children: ReactNode }) {
  const { user, identityGeneration, isLoading } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || user?.role !== 'OTHER_STAFF' || typeof user.id !== 'number' || identityGeneration !== generation) return null;
  return <Fragment key={`${generation}:${user.id}`}>{children}</Fragment>;
}

export function OtherStaffFinanceAccess({ children }: { children: ReactNode }) {
  return <FinanceAccess><CurrentOtherStaff>{children}</CurrentOtherStaff></FinanceAccess>;
}
