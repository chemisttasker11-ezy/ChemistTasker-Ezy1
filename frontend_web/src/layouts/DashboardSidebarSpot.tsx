import type { ReactNode } from "react";

// At actual nav size, bespoke silhouettes give frequent destinations their own
// character. Less common destinations still use the existing Lucide icon.
const tile = "var(--ct-sidebar-spot-base)";
const accent = "var(--ct-sidebar-spot-accent)";

const overview = <>
  <rect x="3" y="3" width="7" height="11" rx="2" fill={tile} />
  <rect x="14" y="3" width="7" height="6" rx="2" fill={accent} />
  <rect x="3" y="17" width="7" height="4" rx="1.6" fill={accent} />
  <rect x="14" y="12" width="7" height="9" rx="2" fill={tile} />
</>;

const pharmacy = <>
  <rect x="4" y="7" width="16" height="10" rx="5" transform="rotate(-37 12 12)" fill={tile} />
  <path d="M12 7h3a5 5 0 0 1 0 10h-3Z" transform="rotate(-37 12 12)" fill={accent} />
  <path d="M19 3v3m-1.5-1.5h3" strokeWidth="1.5" />
</>;

const chat = <>
  <path d="M14 11h5a3 3 0 0 1 3 3v4a2 2 0 0 1-2 2h-1l-3 2v-2h-1a3 3 0 0 1-3-3v-3a3 3 0 0 1 2-3Z" fill={accent} />
  <path d="M5 4h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H8l-4 3v-3a2 2 0 0 1-2-2V7a3 3 0 0 1 3-3Z" fill={tile} />
  <path d="M6 8.5h7m-7 3h4" />
</>;

const calendar = (check = false) => <>
  <rect x="3" y="5" width="18" height="16" rx="3" fill={tile} />
  <path d="M3 10V8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2Z" fill={accent} />
  <path d="M8 3v4m8-4v4" />
  {check
    ? <path d="m8 15 2.5 2.5 5-5" />
    : <path d="M7.5 14h3m3 0h3m-9 3h3" />}
</>;

const timesheet = <>
  <path d="M5 3h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill={tile} />
  <path d="M6 7h7m-7 4h4m-4 4h3" />
  <circle cx="16.5" cy="16.5" r="5.5" fill={accent} />
  <path d="M16.5 13.7v3l1.6 1" />
</>;

const invoices = <>
  <path d="M5 2.5h10l4 4V22l-3-1.8L13 22l-3-1.8L7 22l-2-1.5Z" fill={tile} />
  <path d="M15 2.5v4h4Z" fill={accent} />
  <path d="M8.5 8.5h3m-3 4h6.5m-6.5 3.5H15" />
  <circle cx="19.5" cy="17.5" r="3.5" fill={accent} />
  <path d="M18.5 17.5h2" strokeWidth="1.4" />
</>;

const post = <>
  <rect x="3.5" y="6" width="16.5" height="15" rx="2.5" fill={tile} />
  <path d="M8 4v4m7-4v4m-11.5 3H20" />
  <rect x="12" y="12" width="10" height="10" rx="3.5" fill={accent} />
  <path d="M14.8 17h4.4M17 14.8v4.4m-10-3h1.5" />
</>;

const shiftCentre = <>
  <path d="M6 3.5h12a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5H6A3.5 3.5 0 0 1 2.5 17V7A3.5 3.5 0 0 1 6 3.5Z" fill={tile} />
  <path d="M7 16.8v-3.2m0-3V7m4 9.8v-1.6m0-4V7m4 9.8v-5m0-3.5V7" strokeWidth="1.5" />
  <circle cx="7" cy="12" r="1.6" fill={accent} />
  <circle cx="11" cy="13.6" r="1.6" fill={accent} />
  <circle cx="15" cy="10" r="1.6" fill={accent} />
</>;

const profile = <>
  <rect x="2.5" y="5" width="19" height="14" rx="3" fill={tile} />
  <circle cx="8" cy="10.3" r="2" fill={accent} />
  <path d="M4.8 16a3.3 3.3 0 0 1 6.4 0m2.8-5.5h4.2M14 14h3" strokeWidth="1.6" />
  <path d="M9.5 5V3h5v2" />
</>;

const artwork: Record<string, ReactNode> = {
  overview,
  onboarding: profile,
  "manage-pharmacies": pharmacy,
  chat,
  calendar: calendar(),
  roster: calendar(true),
  "leave-balances": calendar(true),
  "post-shift": post,
  "shift-center": shiftCentre,
  shifts: shiftCentre,
  timesheets: timesheet,
  "my-hours": timesheet,
  invoice: invoices,
};

export function dashboardSidebarSpot(path: string) {
  const name = path.split("?")[0].replace(/\/+$/, "").split("/").pop() ?? "";
  return Object.prototype.hasOwnProperty.call(artwork, name) ? artwork[name] : null;
}
