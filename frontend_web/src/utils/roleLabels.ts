import { ADMIN_LEVEL_LABELS, type AdminLevel } from "@chemisttasker/shared-core";

const OTHER_STAFF_ROLE_LABELS: Record<string, string> = {
  INTERN: "Intern Pharmacist",
  TECHNICIAN: "Dispensary Technician",
  ASSISTANT: "Pharmacy Assistant",
  STUDENT: "Pharmacy Student",
};

export function otherStaffRoleLabel(roleType?: string | null, fallback = "Pharmacy team") {
  const normalized = String(roleType || "").trim().toUpperCase();
  return OTHER_STAFF_ROLE_LABELS[normalized] ?? fallback;
}

export function dashboardTitleForRole(role?: string | null, otherStaffRoleType?: string | null) {
  const normalized = String(role || "").toUpperCase();
  if (normalized === "OWNER") return "Owner Dashboard";
  if (normalized === "PHARMACIST") return "Pharmacist Dashboard";
  if (normalized === "OTHER_STAFF") return `${otherStaffRoleLabel(otherStaffRoleType)} Dashboard`;
  if (normalized === "EXPLORER") return "New to pharmacy dashboard";
  if (normalized.includes("ORG") || normalized === "ORGANIZATION") return "Organization Dashboard";
  return "Dashboard";
}

export function userRoleLabel(role?: string | null, otherStaffRoleType?: string | null) {
  const normalized = String(role || "").toUpperCase();
  if (normalized === "OTHER_STAFF") return otherStaffRoleLabel(otherStaffRoleType);
  if (normalized === "EXPLORER") return "New to pharmacy";
  if (normalized.includes("ORG") || normalized === "ORGANIZATION") return "Organization";
  if (!normalized) return "Member";
  return normalized
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Display an assignment level without exposing raw API codes or inferring authority. */
export function adminAssignmentLabel(level: unknown, fallback = "Admin") {
  const normalized = typeof level === "string" ? level.trim().toUpperCase() : "";
  return Object.prototype.hasOwnProperty.call(ADMIN_LEVEL_LABELS, normalized)
    ? ADMIN_LEVEL_LABELS[normalized as AdminLevel]
    : fallback;
}
