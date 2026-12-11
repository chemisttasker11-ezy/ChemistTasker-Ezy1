// Classify ownership only; access still comes from the server's pharmacy list.
type OwnerMembership = {
  role?: unknown;
  is_pharmacy_owner?: unknown;
  pharmacy_id?: unknown;
  pharmacyId?: unknown;
  pharmacy?: { id?: unknown } | number | string | null;
};
type OwnerAccount = {
  memberships?: unknown;
  owned_pharmacies?: unknown;
  owner_pharmacies?: unknown;
};
type Assignment = { admin_level?: unknown; pharmacy_id?: unknown; is_active?: unknown };

function pharmacyId(raw: unknown) {
  if (typeof raw !== "number" && !(typeof raw === "string" && /^[1-9]\d*$/.test(raw))) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function classifyOwnedPharmacyIds(user: OwnerAccount | null | undefined, assignments: readonly Assignment[]) {
  const ids = new Set<number>();
  const add = (raw: unknown) => {
    const id = pharmacyId(raw);
    if (id !== null) ids.add(id);
  };
  for (const membership of (Array.isArray(user?.memberships) ? user.memberships : []) as (OwnerMembership | null)[]) {
    if (!membership || !(["OWNER", "PHARMACY_OWNER"].includes(String(membership.role ?? "").toUpperCase())
      || membership.is_pharmacy_owner === true)) continue;
    const pharmacy = membership.pharmacy;
    add(membership.pharmacy_id ?? membership.pharmacyId ?? (typeof pharmacy === "object" ? pharmacy?.id : pharmacy));
  }
  for (const row of assignments) {
    if (row?.is_active !== false && String(row?.admin_level ?? "").toUpperCase() === "OWNER") add(row.pharmacy_id);
  }
  for (const field of [user?.owned_pharmacies, user?.owner_pharmacies]) {
    if (Array.isArray(field)) field.forEach((item) => add(item?.id ?? item));
  }
  return ids;
}

export function selectOverviewPharmacies<T extends { id: string | number }>(
  authorized: readonly T[], ownedIds: ReadonlySet<number>, delegatedPharmacyId: number | null,
): T[] {
  return authorized.filter((item) => {
    const id = pharmacyId(item.id);
    return id !== null && (delegatedPharmacyId !== null ? id === delegatedPharmacyId : ownedIds.has(id));
  });
}
