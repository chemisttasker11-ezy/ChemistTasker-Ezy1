import { Tab, Tabs } from "@mui/material";
import type { ReactNode } from "react";

export type SegmentTab<T extends string> = { value: T; label: string; icon?: ReactNode };

const tabId = (idPrefix: string, value: string) => `${idPrefix}-tab-${value}`;
const panelId = (idPrefix: string) => `${idPrefix}-panel`;

/** Props for the element that shows the selected section, so assistive tech links it to its tab. */
export function tabPanelProps(idPrefix: string, value: string) {
  return { role: "tabpanel", id: panelId(idPrefix), "aria-labelledby": tabId(idPrefix, value), tabIndex: 0 } as const;
}

/**
 * Equal-width pill tabs (Figma Shift Centre style). The selected pill is soft violet with deep-violet text;
 * the others are white with a hairline border. Use for page-level section switches with 2–5 options.
 * Built on MUI Tabs: arrow keys, Home and End move focus; Enter or Space opens the focused section.
 */
export default function SegmentTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
  mobileWrap = false,
  mobileList = false,
}: {
  tabs: SegmentTab<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** Prefix for tab and panel ids; pair with `tabPanelProps(idPrefix, value)` on the content. */
  idPrefix: string;
  /** Keep each tab at its natural width on phones; wrap only when the labels don't fit. */
  mobileWrap?: boolean;
  /** Use a lighter secondary list nav treatment on phones, under the primary section pills. */
  mobileList?: boolean;
}) {
  return (
    <Tabs
      value={value}
      onChange={(_, next: T) => { if (next !== value) onChange(next); }}
      aria-label={label}
      variant="fullWidth"
      slotProps={{ indicator: { sx: { display: "none" } } }}
      sx={{
        minHeight: 0,
        p: { xs: mobileList ? 0 : 0.75, sm: 1 },
        borderRadius: { xs: mobileList ? 0 : "var(--ct-card-radius)", sm: "var(--ct-card-radius)" },
        border: { xs: mobileList ? 0 : "1px solid var(--ct-border-color)", sm: "1px solid var(--ct-border-color)" },
        borderBottom: "1px solid var(--ct-border-color)",
        bgcolor: { xs: mobileList ? "transparent" : "var(--ct-surface-bg)", sm: "var(--ct-surface-bg)" },
        "& .MuiTabs-list, & .MuiTabs-flexContainer": {
          gap: { xs: mobileList ? 0.25 : 0.5, sm: 1.25 },
          ...(mobileWrap ? { flexWrap: { xs: "wrap", sm: "nowrap" } } : {}),
        },
        ...(mobileWrap ? {
          "& .MuiTab-root": {
            flex: { xs: "1 0 auto", sm: "1 1 0" },
            minWidth: { xs: 44, sm: 0 },
            maxWidth: "none",
            px: { xs: mobileList ? 0.875 : 0.625, sm: 2 },
          },
        } : {}),
      }}
    >
      {tabs.map((tab) => (
        <Tab
          key={tab.value}
          value={tab.value}
          id={tabId(idPrefix, tab.value)}
          aria-controls={panelId(idPrefix)}
          icon={tab.icon as React.ReactElement | undefined}
          iconPosition="start"
          label={tab.label}
          disableRipple
          sx={{
            minWidth: 0,
            minHeight: 44,
            px: { xs: 0.75, sm: 2 },
            gap: 1,
            borderRadius: "14px",
            textTransform: "none",
            fontSize: { xs: 12.5, sm: 14 },
            fontWeight: 500,
            whiteSpace: "nowrap",
            color: "var(--ct-text-secondary)",
            border: "1px solid var(--ct-border-color)",
            transition: "background-color 160ms ease, color 160ms ease",
            "&:hover": { bgcolor: "var(--ct-hover-bg)", color: "var(--ct-text-primary)" },
            "&.Mui-selected": { color: "var(--ct-accent-strong)", bgcolor: "var(--ct-tone-violet-bg)", borderColor: "transparent", fontWeight: 600 },
            ...(mobileList ? {
              "@media (max-width: 599.95px)": {
                border: "1px solid transparent",
                borderBlockEndWidth: 2,
                borderRadius: "8px 8px 0 0",
                "&.Mui-selected": { bgcolor: "transparent", borderBlockEndColor: "var(--ct-accent-strong)" },
              },
            } : {}),
            "&.Mui-focusVisible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: { xs: mobileWrap ? "-2px" : "2px", sm: "2px" } },
            "& .MuiTab-iconWrapper": { m: 0 },
            "& svg": { width: 16, height: 16, strokeWidth: 1.75, flexShrink: 0 },
            "@media (prefers-reduced-motion: reduce)": { transition: "none" },
          }}
        />
      ))}
    </Tabs>
  );
}
