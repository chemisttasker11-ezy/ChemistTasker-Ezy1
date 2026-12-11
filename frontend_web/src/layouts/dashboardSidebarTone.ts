export type DashboardSidebarTone = "violet" | "blue" | "cyan" | "magenta" | "neutral";

type SidebarInkTone = Exclude<DashboardSidebarTone, "neutral">;

/** Use neighbouring brand colours in the same way as the skill symbol fills. */
export const SIDEBAR_INK_ACCENT: Record<SidebarInkTone, SidebarInkTone> = {
  violet: "cyan",
  cyan: "blue",
  blue: "violet",
  magenta: "violet",
};

/** Presentation only: existing glyphs and destinations stay owned by navigation. */
export function dashboardSidebarTone(path: string): DashboardSidebarTone {
  const [pathname, query] = path.split("?", 2);
  const segment = pathname.replace(/\/+$/, "").split("/").pop();

  switch (segment) {
    case "calendar":
    case "roster":
    case "attendance":
    case "attendance-reviews":
    case "availability":
    case "leave-balances":
    case "my-hours":
    case "timesheets":
      return "cyan";
    case "chat":
    case "pharmacy-hub":
    case "manage-pharmacies":
    case "my-pharmacies":
    case "my-chain":
    case "memberships":
    case "invite":
    case "learning":
      return "blue";
    case "invoice":
    case "settings":
      return "magenta";
    case "interests":
      return new URLSearchParams(query).get("publish_availability") === "1" ? "cyan" : "magenta";
    case "logout":
      return "neutral";
    default:
      return "violet";
  }
}
