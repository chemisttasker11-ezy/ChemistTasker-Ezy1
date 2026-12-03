import { useAdminScope } from "../../../contexts/AdminScopeContext";
import HistoryShiftsPage from "../sidebar/HistoryShiftsPage";

export default function AdminHistoryShiftsPage() {
  const { pharmacyId } = useAdminScope();
  return <HistoryShiftsPage outcomesAdminPharmacyId={pharmacyId} />;
}
