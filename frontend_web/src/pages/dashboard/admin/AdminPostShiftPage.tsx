import { Alert, Button, Stack, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { ADMIN_CAPABILITY_MANAGE_ROSTER } from "../../../constants/adminCapabilities";
import { useAdminScope } from "../../../contexts/AdminScopeContext";
import { useAuth } from "../../../contexts/AuthContext";
import PostShiftPage from "../sidebar/PostShiftPage";

export default function AdminPostShiftPage() {
  const { pharmacyId } = useAdminScope();
  const { hasCapability } = useAuth();

  // The admin shell confirms an assignment, not roster authority for its site.
  // Match the same pharmacy capability used for posting and private drafts.
  if (!hasCapability(ADMIN_CAPABILITY_MANAGE_ROSTER, pharmacyId)) {
    const scope = new URLSearchParams({ workspace: "internal", pharmacy_id: String(pharmacyId) });
    return (
      <Alert severity="warning" sx={{ "& .MuiAlert-message": { minWidth: 0 } }}>
        <Stack spacing={1} alignItems="flex-start">
          <Typography>You don’t have permission to post shifts for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.</Typography>
          <Button component={RouterLink} to={`/dashboard/admin/${pharmacyId}/overview?${scope}`} color="inherit" sx={{ minHeight: 44 }}>
            Back to overview
          </Button>
        </Stack>
      </Alert>
    );
  }

  return <PostShiftPage />;
}
