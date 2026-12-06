import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Box, CssBaseline, ThemeProvider, Typography } from "@mui/material";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/outfit/500.css";
import DashboardContentState from "../../../src/components/dashboard/DashboardContentState";
import { createSleekTheme } from "../../../src/theme/sleekTheme";

const options = new URLSearchParams(location.search);
const dark = options.get("theme") === "dark";
const kind = options.get("state") === "error" ? "error" : options.get("state") === "loading" ? "loading" : "empty";
const inline = options.get("treatment") === "inline";
const withheld = options.has("withheld");
const noCopy = options.has("noCopy");
const attendance = options.has("attendance");
if (options.has("large")) document.documentElement.style.setProperty("font-size", "200%");
document.documentElement.dataset.ctTheme = dark ? "dark" : "light";

function Fixture() {
  const [actions, setActions] = useState<string[]>([]);
  const long = options.has("long");
  const isError = kind === "error";
  const title = attendance ? "Couldn’t load attendance to approve"
    : kind === "loading" ? "Loading timesheets" : isError ? "Couldn’t load these timesheets" : "No timesheets match";
  const description = attendance
    ? "Your selected pharmacy hasn’t changed. Try checking attendance again, or open rostered timesheets for a rostered shift."
    : long
    ? "Your selected pharmacy and dates have not changed. This is an unusually long contextual note for narrow layouts. WorkspaceReferenceWithoutAnyBreaks012345678901234567890123456789."
    : isError ? "Your pharmacy and dates are still selected. Try again to check this period." : "Try another name or approval status.";
  const actionLabel = attendance ? "Try again" : long ? "Clear the currently selected shift status and staff filters" : isError ? "Try again" : "Clear filters";
  const secondaryLabel = attendance ? "Open rostered timesheets"
    : long ? "Open the timesheets from the previous approved period" : "Open timesheet history";

  return (
    <ThemeProvider theme={createSleekTheme(dark ? "dark" : "light")}>
      <CssBaseline />
      <Box component="main" data-ct-tokens="" sx={{ maxWidth: options.has("panel") ? 318 : 1024, mx: "auto", px: 2, pt: 3, pb: 4 }}>
        <Typography component="h1" variant="h4" gutterBottom
          sx={attendance ? { fontSize: "1.75rem", overflowWrap: "anywhere" } : undefined}>
          {attendance ? "Attendance approvals" : "Timesheets"}
        </Typography>
        <Typography component="p" sx={{ mt: 0, mb: 2, color: "var(--ct-text-secondary)" }}>Current period · Demo pharmacy</Typography>
        <form onSubmit={(event) => { event.preventDefault(); setActions(history => [...history, "FORM"]); }}>
          <DashboardContentState
            kind={kind}
            title={title}
            description={noCopy ? undefined : description}
            actionLabel={actionLabel}
            onAction={withheld ? undefined : () => setActions(history => [...history, "PRIMARY"])}
            secondaryAction={withheld || noCopy ? undefined : {
              label: secondaryLabel,
              onAction: () => setActions(history => [...history, "SECONDARY"]),
            }}
            presentation={inline ? "inline" : undefined}
            compact={options.has("compact")}
          />
        </form>
        <output hidden data-activations={actions.join(",")} />
      </Box>
    </ThemeProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
