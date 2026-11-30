import { availabilityPitchSnapshot } from '@chemisttasker/shared-core';
import { ENGAGEMENT_LABELS } from "./constants";
import skillsRegistry from "../../../../../../shared-core/skills_registry.json";
import { skillId, skillLabel, newcomerTypeLabel } from "@chemisttasker/shared-core";

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/(^|\s)\S/g, (t) => t.toUpperCase());

const formatRoleLabel = (role?: string | null) => {
  if (!role) return "New to pharmacy";
  const code = role.toUpperCase();
  if (code === "EXPLORER") return "New to pharmacy";
  if (code === "OTHER_STAFF") return "Pharmacy team";
  return newcomerTypeLabel(role) ?? titleCase(role);
};

const formatWorkType = (workType?: string | null) => {
  if (!workType) return "";
  return titleCase(workType);
};

const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const toIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const todayIso = () => toIsoDate(new Date());

const mapAvailabilityToPitchSlots = availabilityPitchSnapshot;

const allWorkTypes = Object.values(ENGAGEMENT_LABELS);


const codeToLabel = new Map(skillsRegistry.skills.map(skill => [skill.code, skill.label]));
const codeToCategory = new Map(skillsRegistry.skills.map(skill => [
  skill.code,
  skill.group === "Clinical Services" ? "clinical_services" :
  skill.group === "Software & Digital" ? "dispense_software" : "expanded_scope"
] as const));
const resolveTalentSkillCode = (value: string) => skillId(skillsRegistry as any, value);
const resolveTalentSkillLabel = (value: string) => skillLabel(skillsRegistry as any, value);

export { formatRoleLabel, formatWorkType, mapAvailabilityToPitchSlots, allWorkTypes, codeToLabel, codeToCategory, resolveTalentSkillCode, resolveTalentSkillLabel, isIsoDate, todayIso };
