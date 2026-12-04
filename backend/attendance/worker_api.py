"""A worker's own attendance API: status, clock in and out, breaks and their kiosk PIN."""
from django.core.exceptions import (
    PermissionDenied as DjangoPermissionDenied,
    ValidationError as DjangoValidationError,
)
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from attendance.credentials import pin_eligible_memberships, verify_signed_pharmacy_qr, worker_update_own_pin
from attendance.throttles import WorkerClockInThrottle, WorkerClockOutThrottle
from attendance.transitions import (
    ClockOutNoteConflict,
    ConfirmOppositeActionRequired,
    StaleConfirmation,
    clock_in,
    clock_out,
    end_break,
    get_active_session_status,
    start_break,
)
from attendance.api_support import (_confirm_opposite, _confirmation_session_id,
                                    STALE_CONFIRMATION_RESPONSE, _unexpected_error_response)


class WorkerAttendanceStatusView(APIView):
    """
    GET /api/v1/attendance/worker/status/
    Authenticated worker fetches their active session, break state, and provisional status.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        status_info = get_active_session_status(request.user)
        if status_info is None:
            return Response({
                "has_active_session": False,
                "session_id": None,
                "pharmacy_id": None,
                "pharmacy_name": None,
                "started_at": None,
                "is_provisional": False,
                "cover_type": None,
                "is_on_break": False,
                "last_event_type": None,
            })
        return Response({
            "has_active_session": True,
            "session_id": status_info["session_id"],
            "pharmacy_id": status_info["pharmacy_id"],
            "pharmacy_name": status_info["pharmacy_name"],
            "started_at": status_info["started_at"].isoformat() if status_info["started_at"] else None,
            "is_provisional": status_info["is_provisional"],
            "cover_type": status_info["cover_type"],
            "is_on_break": status_info["is_on_break"],
            "last_event_type": status_info["last_event_type"],
        })


class WorkerClockInView(APIView):
    """
    POST /api/v1/attendance/worker/clock-in/
    Worker scans a signed QR code displayed on the pharmacy kiosk.
    Body: {"qr_token": str}
    """
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [WorkerClockInThrottle]

    def post(self, request):
        qr_token = request.data.get("qr_token")
        if not qr_token:
            return Response({"error": "qr_token is required."}, status=status.HTTP_400_BAD_REQUEST)

        valid, qr_session, reason = verify_signed_pharmacy_qr(qr_token)
        if not valid:
            return Response({"error": f"QR verification failed: {reason}"}, status=status.HTTP_400_BAD_REQUEST)

        request_id = request.data.get("request_id")
        confirm_opposite = _confirm_opposite(request)

        try:
            session, in_event = clock_in(
                user=request.user,
                pharmacy=qr_session.pharmacy,
                signed_qr_token=qr_token,
                request_id=request_id,
                confirm_opposite=confirm_opposite,
                expected_closed_session_id=_confirmation_session_id(request, "CLOCK_IN"),
            )
            return Response({
                "session_id": session.id,
                "pharmacy_id": session.pharmacy_id,
                "pharmacy_name": session.pharmacy.name,
                "started_at": session.started_at.isoformat(),
                "is_provisional": session.is_provisional,
                "status": "CLOCKED_IN",
            }, status=status.HTTP_201_CREATED)
        except StaleConfirmation:
            return Response(STALE_CONFIRMATION_RESPONSE, status=status.HTTP_409_CONFLICT)
        except ConfirmOppositeActionRequired as e:
            return Response(e.to_dict(), status=status.HTTP_409_CONFLICT)
        except (DjangoValidationError, PermissionDenied) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return _unexpected_error_response(request, "clock in")


class WorkerBreakStartView(APIView):
    """
    POST /api/v1/attendance/worker/break-start/
    Worker initiates an in-app break.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            event = start_break(request.user, break_kind=request.data.get("break_kind", ""))
            return Response({
                "status": "ON_BREAK",
                "break_kind": event.break_kind,
                "event_id": event.id,
                "started_at": event.occurred_at.isoformat(),
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class WorkerBreakEndView(APIView):
    """
    POST /api/v1/attendance/worker/break-end/
    Worker ends their in-app break.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            event = end_break(request.user)
            return Response({
                "status": "WORKING",
                "event_id": event.id,
                "ended_at": event.occurred_at.isoformat(),
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class WorkerClockOutView(APIView):
    """
    POST /api/v1/attendance/worker/clock-out/
    Worker scans a signed QR code at the pharmacy kiosk to finish their shift.
    Body: {"qr_token": str}
    """
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [WorkerClockOutThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def post(self, request):
        qr_token = request.data.get("qr_token")
        if not qr_token:
            return Response({"error": "qr_token is required."}, status=status.HTTP_400_BAD_REQUEST)

        request_id = request.data.get("request_id")
        confirm_opposite = _confirm_opposite(request)

        try:
            expected_session_id = _confirmation_session_id(request, "CLOCK_OUT")
            if expected_session_id is None and "observed_session_id" in request.data:
                observed = request.data.get("observed_session_id")
                if (isinstance(observed, bool) or not isinstance(observed, (int, str))
                        or not str(observed).isascii() or not str(observed).isdigit()
                        or int(observed) <= 0):
                    raise StaleConfirmation()
                expected_session_id = int(observed)
            session, out_event = clock_out(
                user=request.user,
                signed_qr_token=qr_token,
                request_id=request_id,
                confirm_opposite=confirm_opposite,
                expected_session_id=expected_session_id,
                note=request.data.get("note"),
            )
            return Response({
                "session_id": session.id,
                "pharmacy_id": session.pharmacy_id,
                "pharmacy_name": session.pharmacy.name,
                "started_at": session.started_at.isoformat(),
                "ended_at": session.ended_at.isoformat() if session.ended_at else None,
                "status": "CLOCKED_OUT",
                "clock_out_note": out_event.clock_out_note if out_event else "",
            })
        except ClockOutNoteConflict:
            return Response({
                "code": "CLOCK_OUT_NOTE_CONFLICT",
                "error": "This session is already clocked out with a different note. Review your recorded attendance.",
            }, status=status.HTTP_409_CONFLICT)
        except StaleConfirmation:
            return Response(STALE_CONFIRMATION_RESPONSE, status=status.HTTP_409_CONFLICT)
        except ConfirmOppositeActionRequired as e:
            return Response(e.to_dict(), status=status.HTTP_409_CONFLICT)
        except (DjangoValidationError, PermissionDenied) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return _unexpected_error_response(request, "clock out")


class WorkerUpdatePinView(APIView):
    """
    POST /api/v1/attendance/worker/pin/update/
    Logged-in worker sets or changes their attendance PIN from the web/mobile app.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        memberships = pin_eligible_memberships().filter(
            user=request.user,
        ).select_related("pharmacy", "worker_pin").order_by("pharmacy__name", "pk")
        return Response({"pharmacies": [{
            "id": membership.pharmacy_id,
            "name": membership.pharmacy.name,
            "has_pin": bool(getattr(membership, "worker_pin", None)
                            and membership.worker_pin.has_usable_pin),
        } for membership in memberships]})

    def post(self, request):
        new_pin = request.data.get("new_pin")
        if not new_pin:
            return Response({"error": "new_pin is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            worker_pin = worker_update_own_pin(request.user, new_pin, request.data.get("pharmacy_id"))
            return Response({
                "success": True,
                "message": "Attendance PIN updated successfully.",
                "pharmacy_id": worker_pin.membership.pharmacy_id,
            }, status=status.HTTP_200_OK)
        except (DjangoPermissionDenied, PermissionDenied) as e:
            return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as e:
            msg = e.messages[0] if hasattr(e, "messages") and e.messages else str(e)
            return Response({"error": msg}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return _unexpected_error_response(request, "update the PIN")
