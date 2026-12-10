"""Download reviewed payroll time from the locked manifest, never live totals."""
import json
import csv
import io
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.http import HttpResponse
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from workforce.models import TimesheetManifest, TimesheetPeriod, TimesheetRevision
from workforce.permissions import require_manage_pharmacy


def spreadsheet_cell(value):
    """Quote text that spreadsheet applications may otherwise execute as a formula."""
    text = "" if value is None else str(value)
    if text.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")):
        return "'" + text
    return text


def _worked_bounds(day, zone):
    if "worked_start" in day:
        return day["worked_start"], day["worked_end"]
    start, end = day.get("actual_start"), day.get("actual_end")
    if start and end and day.get("date"):
        work_date = date.fromisoformat(day["date"])
        midnight = datetime.combine(work_date, time.min, tzinfo=zone)
        next_midnight = datetime.combine(work_date + timedelta(days=1), time.min, tzinfo=zone)
        if midnight <= datetime.fromisoformat(start) <= datetime.fromisoformat(end) <= next_midnight:
            return start, end
    return None, None


def payroll_csv(period_id, user):
    # Correction/re-lock uses this same first lock. The bytes therefore belong to
    # one current locked manifest, including any explicit adjustment identity.
    with transaction.atomic():
        period = TimesheetPeriod.objects.select_for_update(of=("self",)).select_related("pharmacy").get(pk=period_id)
        require_manage_pharmacy(user, period.pharmacy)
        if period.status != TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Lock the reviewed period before exporting payroll time.")
        manifest = TimesheetManifest.objects.get(period=period)
        snapshot = manifest.snapshot or {}
        if not snapshot.get("payroll_enabled"):
            raise ValidationError("Payroll preparation was not enabled for this locked period.")
        frozen = {row["timesheet_id"]: row for row in snapshot.get("timesheets", [])}
        # A manifest's CSV bytes never change: manifests locked before format 2 omit the worked bounds.
        worked_columns = snapshot.get("payroll_csv_format", 1) >= 2
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow([
            "manifest_hash", "supersedes_manifest_hash", "pharmacy_id", "period_start", "period_end",
            "timesheet_id", "revision_number", "worker_id", "worker_name", "assignment_id", "work_date",
            "actual_start", "actual_end", "worked_minutes", "recorded_break_minutes", "rostered_start",
            "rostered_end", "planned_break_minutes", "employment_engagement_id",
            "actual_work_minutes", "recorded_paid_break_minutes", "recorded_unpaid_break_minutes",
            "planned_paid_break_minutes", "planned_unpaid_break_minutes", "planned_breaks",
            *(["worked_start", "worked_end"] if worked_columns else []),
        ])
        for row in snapshot.get("payroll_export", []):
            authority = frozen.get(row.get("timesheet_id"), {})
            payroll_ids = set(authority.get("settlement_routing", {}).get("payroll_assignment_ids", []))
            revision = TimesheetRevision.objects.get(
                timesheet_id=row["timesheet_id"], revision_number=row["revision_number"],
                source_fingerprint=authority.get("source_fingerprint"),
                timesheet__period=period, timesheet__user_id=row["worker_id"],
            )
            worker_name = (revision.snapshot.get("worker") or {}).get("name", "")
            zone = ZoneInfo(revision.snapshot.get("period", {}).get("timezone") or period.timezone)
            for day in row.get("days", []):
                # Fail closed for corrupt or legacy mixed settlement rows; never
                # substitute total reviewed minutes that may contain invoices.
                if day.get("assignment_id") not in payroll_ids:
                    raise ValidationError("The payroll manifest needs review before export.")
                worked = list(_worked_bounds(day, zone)) if worked_columns else []
                writer.writerow(map(spreadsheet_cell, [
                    manifest.manifest_hash, (snapshot.get("adjustment") or {}).get("supersedes_manifest_hash", ""),
                    snapshot["pharmacy_id"], snapshot["start_date"], snapshot["end_date"],
                    row["timesheet_id"], row["revision_number"], row["worker_id"], worker_name,
                    day["assignment_id"], day.get("date"), day.get("actual_start"), day.get("actual_end"),
                    day.get("worked_minutes", 0), day.get("recorded_break_minutes", 0),
                    day.get("rostered_start"), day.get("rostered_end"), day.get("planned_break_minutes", 0),
                    day.get("employment_engagement_public_id"),
                    day.get("actual_work_minutes", day.get("worked_minutes", 0)),
                    day.get("recorded_paid_break_minutes", 0),
                    day.get("recorded_unpaid_break_minutes", day.get("recorded_break_minutes", 0)),
                    day.get("planned_paid_break_minutes", 0),
                    day.get("planned_unpaid_break_minutes", day.get("planned_break_minutes", 0)),
                    json.dumps(day.get("planned_breaks", []), sort_keys=True, separators=(",", ":")),
                    *worked,
                ]))
        filename = f"chemisttasker-payroll-{period.pk}-{manifest.manifest_hash[:12]}.csv"
        return output.getvalue(), filename, manifest.manifest_hash


class TimesheetPayrollExportView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            content, filename, manifest_hash = payroll_csv(pk, request.user)
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except PermissionDenied:
            return Response({"error": "You cannot export payroll for this pharmacy."}, status=status.HTTP_403_FORBIDDEN)
        except (TimesheetManifest.DoesNotExist, TimesheetRevision.DoesNotExist):
            return Response({"error": "The locked payroll record needs review before export."}, status=status.HTTP_409_CONFLICT)
        except ValidationError as exc:
            return Response({"error": "; ".join(exc.messages)}, status=status.HTTP_409_CONFLICT)
        response = HttpResponse("\ufeff" + content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["X-Payroll-Manifest"] = manifest_hash
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
