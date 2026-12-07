import { useEffect, useState, type ReactNode } from "react";
import { Box } from "@mui/material";
import DashboardContentState from "../../components/dashboard/DashboardContentState";
import { useAuth, type User } from "../../contexts/AuthContext";
import { getOwnerSetupStatus, type OwnerSetupStatus } from "../../utils/ownerSetup";

type SetupRead = {
  user: User | null | undefined;
  attempt: number;
  status: OwnerSetupStatus | null;
};

export default function OwnerSetupReadBoundary({
  subject,
  children,
}: {
  subject: "owner setup" | "pharmacy setup";
  children: (status: OwnerSetupStatus) => ReactNode;
}) {
  const { user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<SetupRead | null>(null);

  useEffect(() => {
    let active = true;
    void getOwnerSetupStatus(user)
      .then((status) => {
        if (active) setResult({ user, attempt, status });
      })
      .catch(() => {
        if (active) setResult({ user, attempt, status: null });
      });
    return () => {
      active = false;
    };
  }, [attempt, user]);

  // A previous session's or attempt's result is not authority to show the form.
  const current = result?.user === user && result?.attempt === attempt ? result : null;
  if (current?.status) return <>{children(current.status)}</>;

  return (
    <Box sx={{ maxWidth: 760, mx: "auto", p: 3 }}>
      {current ? (
        <DashboardContentState
          kind="error"
          title={`Couldn't load ${subject}`}
          description="This check didn't change your setup. Try again to see where you left off."
          actionLabel="Try again"
          onAction={() => setAttempt((value) => value + 1)}
        />
      ) : (
        <DashboardContentState kind="loading" title={`Checking ${subject}…`} />
      )}
    </Box>
  );
}
