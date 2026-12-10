import type { Dispatch, ReactNode, SetStateAction } from "react";
import {
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { OwnerClaimDialogState, Pharmacy } from "./PharmacyPage.model";

const narrowEditor = "@media (max-width: 359px)";
const fieldBorder = "color-mix(in srgb, var(--ct-text-muted) 75%, var(--ct-input-bg))";

const pharmacyFormSx = {
  color: "var(--ct-text-primary)",
  "& .MuiOutlinedInput-root": {
    bgcolor: "var(--ct-input-bg)",
    borderRadius: 2,
    "& .MuiOutlinedInput-notchedOutline": {
      // The dashboard's legacy dark override otherwise suppresses all field border states.
      borderColor: fieldBorder + " !important",
    },
    "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "var(--ct-text-muted) !important" },
    "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "var(--ct-accent-strong) !important" },
    "&.Mui-error .MuiOutlinedInput-notchedOutline": { borderColor: "var(--ct-status-red-fg) !important" },
  },
  "& .MuiInputLabel-root": { color: "var(--ct-text-secondary)", fontSize: "0.875rem" },
  "& .MuiInputLabel-root.Mui-focused": { color: "var(--ct-accent-strong)" },
  "& .MuiInputLabel-root.Mui-error, & .MuiFormHelperText-root.Mui-error": {
    color: "var(--ct-status-red-fg) !important",
  },
  "& .MuiCheckbox-root.Mui-checked:not(.Mui-disabled)": { color: "var(--ct-accent-strong)" },
  [narrowEditor]: {
    px: 1,
    "& .MuiInputLabel-root:not(.MuiInputLabel-shrink)": {
      whiteSpace: "normal",
      overflowWrap: "anywhere",
      lineHeight: 1.2,
    },
  },
} as const;

const darkEditorTabsSx = {
  "& .MuiTabs-root .MuiTab-root": {
    color: "var(--ct-text-secondary)",
    bgcolor: "var(--ct-surface-bg)",
    borderColor: "var(--ct-border-color)",
    boxShadow: "none",
    "& .MuiTab-iconWrapper": { color: "var(--ct-accent-strong)" },
    "&:hover": { bgcolor: "var(--ct-hover-bg)", borderColor: "var(--ct-text-muted)" },
    "&.Mui-selected, &.Mui-selected:hover": {
      color: "var(--ct-accent-strong)",
      bgcolor: "var(--ct-tone-violet-bg)",
      borderColor: "var(--ct-accent-strong)",
      boxShadow: "none",
      "& .MuiTab-iconWrapper": { color: "inherit" },
    },
    "&.Mui-focusVisible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: 2 },
  },
} as const;

const editorActionSx = { minHeight: 44, maxWidth: "100%", overflowWrap: "anywhere" };
const editorFooterSx = { width: "100%", [narrowEditor]: { flexWrap: "wrap", gap: 1 } };

type Props = {
  ownerDialog: OwnerClaimDialogState;
  setOwnerDialog: Dispatch<SetStateAction<OwnerClaimDialogState>>;
  closeOwnerDialog: () => void;
  handleOwnerRespond: () => void | Promise<void>;
  ownerResponding: boolean;
  canRespondToClaims: boolean;

  pendingDeletePharmacy: Pharmacy | null;
  handleCancelDeletePharmacy: () => void;
  confirmDeletePharmacy: () => void | Promise<void>;
  isDeletingPharmacy: boolean;

  additionalPharmacyPromptOpen: boolean;
  setAdditionalPharmacyPromptOpen: Dispatch<SetStateAction<boolean>>;
  onGoDashboard: () => void;
  onAddAnother: () => void;

  standalone: boolean;
  dialogOpen: boolean;
  closeDialog: () => void;
  editing: boolean;
  isSaving: boolean;
  tabIndex: number;
  lastTabIndex: number;
  handleSave: () => void | Promise<void>;
  handlePreviousTab: () => void;
  handleNextTab: () => void;
  formContent: ReactNode;
};

export default function PharmacyPageDialogs({
  ownerDialog,
  setOwnerDialog,
  closeOwnerDialog,
  handleOwnerRespond,
  ownerResponding,
  canRespondToClaims,
  pendingDeletePharmacy,
  handleCancelDeletePharmacy,
  confirmDeletePharmacy,
  isDeletingPharmacy,
  additionalPharmacyPromptOpen,
  setAdditionalPharmacyPromptOpen,
  onGoDashboard,
  onAddAnother,
  standalone,
  dialogOpen,
  closeDialog,
  editing,
  isSaving,
  tabIndex,
  lastTabIndex,
  handleSave,
  handlePreviousTab,
  handleNextTab,
  formContent,
}: Props) {
  return (
    <>
      <Dialog open={ownerDialog.open} onClose={closeOwnerDialog} fullWidth maxWidth="sm">
        <DialogTitle>
          {ownerDialog.action === "ACCEPTED" ? "Approve claim request" : "Reject claim request"}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Organization: <strong>{ownerDialog.claim?.organization?.name ?? "Unknown organization"}</strong>
          </Typography>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Pharmacy: <strong>{ownerDialog.claim?.pharmacy?.name ?? "Untitled pharmacy"}</strong>
          </Typography>
          <TextField
            label={ownerDialog.action === "ACCEPTED" ? "Optional note to the organization" : "Reason (optional)"}
            multiline
            minRows={3}
            fullWidth
            value={ownerDialog.note}
            onChange={(event) => setOwnerDialog((prev) => ({ ...prev, note: event.target.value }))}
            placeholder={
              ownerDialog.action === "ACCEPTED"
                ? "Add a short note (optional)."
                : "Explain why you are rejecting (optional)."
            }
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeOwnerDialog} disabled={ownerResponding}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color={ownerDialog.action === "ACCEPTED" ? "success" : "error"}
            onClick={handleOwnerRespond}
            disabled={ownerResponding || !canRespondToClaims}
          >
            {ownerResponding ? (
              <CircularProgress size={18} color="inherit" />
            ) : ownerDialog.action === "ACCEPTED" ? (
              "Approve"
            ) : (
              "Reject"
            )}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(pendingDeletePharmacy)}
        onClose={handleCancelDeletePharmacy}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Delete Pharmacy</DialogTitle>
        <DialogContent>
          <Typography>
            {pendingDeletePharmacy
              ? `You are about to delete "${pendingDeletePharmacy.name}". This action can't be undone.`
              : "This action can't be undone."}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCancelDeletePharmacy} disabled={isDeletingPharmacy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={confirmDeletePharmacy}
            disabled={isDeletingPharmacy}
          >
            {isDeletingPharmacy ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={additionalPharmacyPromptOpen}
        onClose={() => setAdditionalPharmacyPromptOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Add another pharmacy?</DialogTitle>
        <DialogContent>
          <Typography>
            Do you want to add another pharmacy now, or go straight to your dashboard?
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setAdditionalPharmacyPromptOpen(false);
              onGoDashboard();
            }}
          >
            Go to Dashboard
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setAdditionalPharmacyPromptOpen(false);
              onAddAnother();
            }}
          >
            Add Another
          </Button>
        </DialogActions>
      </Dialog>

      {!standalone && (
        <Dialog
          open={dialogOpen}
          onClose={closeDialog}
          fullWidth
          maxWidth="xl"
          disableEnforceFocus
          PaperProps={{
            sx: {
              width: "min(1320px, calc(100vw - 32px))",
              maxWidth: "1320px",
              minHeight: "min(860px, calc(100vh - 48px))",
              borderRadius: 4,
              bgcolor: "var(--ct-elevated-bg)",
              border: "1px solid var(--ct-border-color)",
              boxShadow: "0 18px 42px rgba(99, 102, 241, 0.08)",
              overflow: "hidden",
              [narrowEditor]: { m: 1, width: "calc(100% - 16px)" },
            },
          }}
        >
          <DialogTitle>{editing ? "Edit Pharmacy" : "Add Pharmacy"}</DialogTitle>
          <DialogContent
            data-ct-tokens=""
            sx={theme => ({
              minHeight: 640,
              px: { xs: 2, md: 3 },
              pb: 2,
              ...pharmacyFormSx,
              ...(theme.palette.mode === "dark" ? darkEditorTabsSx : {}),
            })}
          >
            {formContent}
          </DialogContent>
          <DialogActions sx={{ px: { xs: 2, md: 3 }, pb: { xs: 2, md: 2.5 }, [narrowEditor]: { px: 1 } }}>
            {editing ? (
              <Stack direction="row" justifyContent="space-between" sx={editorFooterSx}>
                <Button variant="outlined" onClick={handleSave} disabled={isSaving} sx={editorActionSx}>
                  {isSaving ? "Saving..." : "Save Changes"}
                </Button>
                <Stack direction="row" spacing={1.5} useFlexGap sx={{ [narrowEditor]: { ml: "auto", flexWrap: "wrap" } }}>
                  <Button onClick={handlePreviousTab} disabled={isSaving || tabIndex === 0} sx={editorActionSx}>
                    Back
                  </Button>
                  <Button
                    variant="contained"
                    onClick={handleNextTab}
                    disabled={isSaving || tabIndex === lastTabIndex}
                    sx={editorActionSx}
                  >
                    Next
                  </Button>
                </Stack>
              </Stack>
            ) : (
              <Stack direction="row" justifyContent="space-between" sx={editorFooterSx}>
                <Button onClick={tabIndex > 0 ? handlePreviousTab : closeDialog} disabled={isSaving} sx={editorActionSx}>
                  {tabIndex > 0 ? "Back" : "Cancel"}
                </Button>
                <Button
                  variant="contained"
                  onClick={tabIndex === lastTabIndex ? handleSave : handleNextTab}
                  disabled={isSaving}
                  sx={editorActionSx}
                >
                  {tabIndex === lastTabIndex
                    ? isSaving
                      ? "Saving..."
                      : "Create Pharmacy"
                    : "Next"}
                </Button>
              </Stack>
            )}
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
