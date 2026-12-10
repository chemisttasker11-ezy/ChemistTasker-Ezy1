import { replace, type LoaderFunctionArgs } from "react-router-dom";

const SITE_KEYS = ["pharmacy_id", "pharmacy", "pharmacyId"] as const;

function positiveId(value: string | undefined) {
  return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? value : null;
}

/** Carry ordinary list scope, never one-time checkout, notification or action references. */
export function shiftCenterListSearch(search: string, routePharmacyId?: string) {
  const destination = new URLSearchParams();
  if (routePharmacyId !== undefined) {
    const pharmacyId = positiveId(routePharmacyId);
    if (pharmacyId) {
      destination.set("workspace", "internal");
      destination.set("pharmacy_id", pharmacyId);
    }
  } else {
    const current = new URLSearchParams(search);
    const modes = current.getAll("workspace");
    const workspace = modes.length === 1 ? modes[0] : null;
    if (workspace === "internal" || workspace === "platform") destination.set("workspace", workspace);

    const sites = SITE_KEYS.flatMap(key => current.getAll(key));
    const pharmacyId = sites.length === 1 ? positiveId(sites[0]) : null;
    if (workspace !== "platform" && pharmacyId) destination.set("pharmacy_id", pharmacyId);
  }
  const query = destination.toString();
  return query ? `?${query}` : "";
}

// Normalize the list entry before a dashboard workspace effect sees the old
// location. The destination is the same dashboard's existing guarded child.
export function shiftCenterIndexLoader({ request, params }: LoaderFunctionArgs) {
  const { search } = new URL(request.url);
  return replace(`active${shiftCenterListSearch(search, params.pharmacyId)}`);
}
