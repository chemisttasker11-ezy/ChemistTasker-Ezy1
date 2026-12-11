import { useEffect, useState } from "react";
import {
  fetchMyConfirmedShifts, formatPharmacyWallMinute, remainingWorkStartInstant, rosterV2,
} from "@chemisttasker/shared-core";
import { getSessionGeneration } from "../../../../landing_next/shared/browser-session";
import { bookedSchedule, publishedSchedule, rosterDateWindow, type Schedule } from "./workerSchedule.model";

type ScheduleScope = { workerId: number; pharmacyId: number | null; session: number; internal: boolean };
export type ScheduleRead =
  | { kind: "loading" | "error" }
  | { kind: "ready"; value: Schedule };

export function useWorkerSchedule(scope: ScheduleScope | null) {
  const workerId = scope?.workerId ?? null;
  const pharmacyId = scope?.pharmacyId ?? null;
  const session = scope?.session ?? null;
  const internal = scope?.internal ?? false;
  const [attempt, setAttempt] = useState(0);
  const key = workerId != null && session != null ? JSON.stringify([workerId, pharmacyId, session, internal, attempt]) : null;
  const [response, setResponse] = useState<{ key: string; read: ScheduleRead } | null>(null);

  useEffect(() => {
    if (key == null || workerId == null || session == null || (internal && pharmacyId == null)) return;
    let active = true;
    const owned = () => active && getSessionGeneration() === session;
    if (owned()) {
      const read = internal && pharmacyId != null
        ? rosterV2.getWorkerRoster(rosterDateWindow(Date.now())).then(
          result => publishedSchedule(result, workerId, pharmacyId, formatPharmacyWallMinute),
        )
        : fetchMyConfirmedShifts().then(result => bookedSchedule(result, remainingWorkStartInstant));
      void read.then(value => {
        if (owned()) setResponse({ key, read: value ? { kind: "ready", value } : { kind: "error" } });
      }).catch(() => {
        if (owned()) setResponse({ key, read: { kind: "error" } });
      });
    }
    return () => { active = false; };
  }, [key, workerId, pharmacyId, session, internal]);

  const read: ScheduleRead | null = !key ? null : response?.key === key ? response.read : { kind: "loading" };
  return { read, retry: () => setAttempt(value => value + 1) };
}
