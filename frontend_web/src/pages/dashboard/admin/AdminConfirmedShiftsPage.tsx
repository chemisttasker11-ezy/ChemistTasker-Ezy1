import { useSyncExternalStore } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { getSessionGeneration, watchSession } from "../../../../landing_next/shared/browser-session";
import { useAdminScope } from "../../../contexts/AdminScopeContext";
import ConfirmedShiftsPage from "../sidebar/ConfirmedShiftsPage";

export default function AdminConfirmedShiftsPage() {
  const { assignment, pharmacyId } = useAdminScope();
  const { user } = useAuth();
  const session = useSyncExternalStore(watchSession, getSessionGeneration);
  if (!user) return null;
  return <ConfirmedShiftsPage key={JSON.stringify([user.id, assignment, pharmacyId, session])}
    delegatedScope={{ pharmacyId, pharmacyName: assignment.pharmacy_name, session }} />;
}
