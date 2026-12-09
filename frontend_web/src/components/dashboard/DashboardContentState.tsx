import type { ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import SearchOffOutlinedIcon from "@mui/icons-material/SearchOffOutlined";
import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";

export type DashboardContentStateKind = "loading" | "empty" | "error";

export type DashboardContentStateProps = {
  kind: DashboardContentStateKind;
  title: string;
  /** Override the card title level when the state replaces a section heading. */
  cardTitleLevel?: "h2" | "h3";
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Opt the centered card into the stable keyboard ring. Inline already has a stable ring. */
  stableActionFocus?: boolean;
  secondaryAction?: { label: string; onAction: () => void };
  /** Use a different existing MUI icon when appropriate to the state. */
  icon?: ReactNode;
  compact?: boolean;
  /** Inline feedback inside an existing workspace panel; centered card remains the default. Loading keeps its existing skeleton. */
  presentation?: "card" | "inline";
};

/**
 * Shared React/Vite content feedback for Figma-inspired empty, loading and
 * failure states. State decisions are owned by the page/API; this is pure UI.
 * This is deliberately composed from the current MUI theme (light/dark) and
 * does not add an independent component library or synthetic endpoint.
 */
export default function DashboardContentState({
  kind,
  title,
  cardTitleLevel = "h3",
  description,
  actionLabel,
  onAction,
  stableActionFocus,
  secondaryAction,
  icon,
  compact = false,
  presentation = "card",
}: DashboardContentStateProps) {
  if (kind === "loading") {
    return (
      <Paper
        variant="outlined"
        aria-busy="true"
        aria-label={title}
        role="status"
        data-ct-state="loading"
        sx={{
          borderRadius: "var(--ct-card-radius)",
          borderColor: "var(--ct-border-color)",
          bgcolor: "var(--ct-surface-bg)",
          p: { xs: 2.25, md: compact ? 2.5 : 3 },
        }}
      >
        <Stack spacing={1.75}>
          <Typography component="span" sx={{ fontSize: 14, fontWeight: 600, color: "var(--ct-text-secondary)" }}>
            {title}
          </Typography>
          {Array.from({ length: compact ? 2 : 3 }, (_, index) => (
            <Box
              key={index}
              sx={{
                display: "flex",
                gap: 1.75,
                alignItems: "center",
                border: "1px solid var(--ct-border-color)",
                borderRadius: "14px",
                p: 1.5,
              }}
            >
              <Skeleton variant="rounded" width={44} height={44} sx={{ borderRadius: "12px", flexShrink: 0 }} />
              <Stack spacing={0.75} sx={{ flex: 1, minWidth: 0 }}>
                <Skeleton variant="text" width={index === 1 ? "60%" : "45%"} height={22} />
                <Skeleton variant="text" width="75%" height={18} />
              </Stack>
            </Box>
          ))}
        </Stack>
      </Paper>
    );
  }

  const isError = kind === "error";
  if (presentation === "inline") {
    return (
      <InlineDashboardContentState
        kind={kind}
        title={title}
        description={description}
        action={actionLabel && onAction ? { label: actionLabel, onAction } : undefined}
        secondaryAction={secondaryAction}
        icon={icon}
        compact={compact}
      />
    );
  }

  return (
    <Paper
      variant="outlined"
      data-ct-state={kind}
      role={isError ? "alert" : "status"}
      sx={{
        width: "100%",
        borderRadius: "var(--ct-card-radius)",
        p: { xs: 3, md: compact ? 3.5 : 5 },
        textAlign: "center",
        bgcolor: "var(--ct-surface-bg)",
        borderColor: isError ? "var(--ct-status-red-bg)" : "var(--ct-border-color)",
      }}
    >
      <Stack alignItems="center" spacing={1.25} sx={{ maxWidth: 520, mx: "auto", minWidth: 0 }}>
        <Box
          aria-hidden="true"
          sx={{
            width: 56,
            height: 56,
            borderRadius: "16px",
            display: "grid",
            placeItems: "center",
            bgcolor: isError ? "var(--ct-status-red-bg)" : "var(--ct-tone-violet-bg)",
            color: isError ? "var(--ct-status-red-fg)" : "var(--ct-tone-violet-fg)",
            "& svg": { fontSize: 26, width: 26, height: 26 },
          }}
        >
          {icon ?? (isError ? <ErrorOutlineIcon /> : actionLabel ? <SearchOffOutlinedIcon /> : <InboxOutlinedIcon />)}
        </Box>
        <Typography component={cardTitleLevel} sx={{ fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: 19, lineHeight: 1.3, color: "var(--ct-text-primary)", overflowWrap: "anywhere" }}>
          {title}
        </Typography>
        {description && (
          <Typography sx={{ fontSize: 14, color: "var(--ct-text-secondary)", lineHeight: 1.6, overflowWrap: "anywhere" }}>
            {description}
          </Typography>
        )}
        {isError && !description && (
          <Alert severity="error" sx={{ width: "100%", justifyContent: "center" }}>
            The request could not be completed.
          </Alert>
        )}
        {actionLabel && onAction && (
          <Button
            type="button"
            variant={isError ? "outlined" : "contained"}
            color={isError ? "error" : "primary"}
            onClick={onAction}
            disableFocusRipple={stableActionFocus}
            sx={{
              mt: 1, minHeight: 44, px: 2.5,
              ...(stableActionFocus && {
                "&.Mui-focusVisible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: 2 },
              }),
            }}
          >
            {actionLabel}
          </Button>
        )}
        {secondaryAction && (
          <Button type="button" variant="text" onClick={secondaryAction.onAction} sx={{ minHeight: 44, px: 2.5 }}>
            {secondaryAction.label}
          </Button>
        )}
      </Stack>
    </Paper>
  );
}

type ContentAction = { label: string; onAction: () => void };

const inlineActionSx = {
  minHeight: 44,
  minWidth: 44,
  maxWidth: "100%",
  px: 1.75,
  py: 0.75,
  fontSize: "0.875rem",
  lineHeight: 1.35,
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  "&.Mui-focusVisible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: 2 },
  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
} as const;

function InlineDashboardContentState({
  kind,
  title,
  description,
  action,
  secondaryAction,
  icon,
  compact,
}: {
  kind: Exclude<DashboardContentStateKind, "loading">;
  title: string;
  description?: string;
  action?: ContentAction;
  secondaryAction?: ContentAction;
  icon?: ReactNode;
  compact: boolean;
}) {
  const isError = kind === "error";
  const detail = description || (isError ? "The request could not be completed." : undefined);
  const tone = isError ? "--ct-status-red" : "--ct-tone-violet";

  return (
    <Paper
      variant="outlined"
      data-ct-state={kind}
      sx={{
        width: "100%",
        minWidth: 0,
        borderRadius: "var(--ct-card-radius)",
        bgcolor: "var(--ct-surface-bg)",
        borderColor: "var(--ct-border-color)",
        p: compact ? 2 : { xs: 2, md: 2.5 },
      }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "flex-start" }}>
        <Box
          aria-hidden="true"
          sx={{
            width: 40, height: 40, flexShrink: 0, borderRadius: "12px", display: "grid", placeItems: "center",
            bgcolor: `var(${tone}-bg)`, color: `var(${tone}-fg)`,
            "& svg": { fontSize: 22, width: 22, height: 22 },
          }}
        >
          {icon ?? (isError ? <ErrorOutlineIcon /> : action ? <SearchOffOutlinedIcon /> : <InboxOutlinedIcon />)}
        </Box>
        <Box role={isError ? "alert" : "status"} sx={{ flex: "1 1 12rem", minWidth: 0, overflowWrap: "anywhere", maxWidth: "66ch" }}>
          <Typography component="h3" sx={{ fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: "1.1875rem", lineHeight: 1.3, color: "var(--ct-text-primary)" }}>
            {title}
          </Typography>
          {detail && (
            <Typography sx={{ color: "var(--ct-text-secondary)", fontSize: "0.875rem", lineHeight: 1.55, mt: 0.5 }}>
              {detail}
            </Typography>
          )}
        </Box>
      </Box>
      {(action || secondaryAction) && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25, mt: 1.75 }}>
          {action && (
            <Button
              type="button"
              variant={isError ? "outlined" : "contained"}
              color={isError ? "error" : "primary"}
              disableRipple
              onClick={action.onAction}
              sx={{
                ...inlineActionSx,
                ...(isError && { color: "var(--ct-status-red-fg)", borderColor: "currentColor" }),
              }}
            >
              {action.label}
            </Button>
          )}
          {secondaryAction && (
            <Button type="button" variant="text" disableRipple onClick={secondaryAction.onAction} sx={inlineActionSx}>
              {secondaryAction.label}
            </Button>
          )}
        </Box>
      )}
    </Paper>
  );
}
