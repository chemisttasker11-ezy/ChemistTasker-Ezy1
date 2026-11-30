"""Authenticated, private correction request workspace and commands."""
from django.core.exceptions import PermissionDenied, ValidationError
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from workforce.correction_requests import (
    CorrectionRequestConflict, correction_request_workspace, decide_correction,
    request_correction, serialize_correction_request,
)
from workforce.models import Timesheet, TimesheetCorrectionRequest


def _response(action):
    try:
        payload, code = action()
    except (Timesheet.DoesNotExist, TimesheetCorrectionRequest.DoesNotExist):
        payload, code = {"detail": "This timesheet or request is unavailable."}, status.HTTP_404_NOT_FOUND
    except PermissionDenied as exc:
        payload, code = {"detail": str(exc)}, status.HTTP_403_FORBIDDEN
    except CorrectionRequestConflict as exc:
        payload, code = {"detail": str(exc)}, status.HTTP_409_CONFLICT
    except ValidationError as exc:
        payload, code = {"detail": "; ".join(exc.messages)}, status.HTTP_400_BAD_REQUEST
    response = Response(payload, status=code)
    response["Cache-Control"] = "private, no-store"
    return response


class TimesheetCorrectionRequestsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        return _response(lambda: (correction_request_workspace(pk, request.user), status.HTTP_200_OK))

    def post(self, request, pk):
        def create():
            row, created = request_correction(timesheet_id=pk, actor=request.user, payload=request.data)
            return serialize_correction_request(row), status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return _response(create)


class TimesheetCorrectionDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, request_id):
        return _response(lambda: (serialize_correction_request(decide_correction(
            timesheet_id=pk, request_id=request_id, actor=request.user, payload=request.data,
        )), status.HTTP_200_OK))
