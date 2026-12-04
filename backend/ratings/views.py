"""Ratings API: create/update, list, summary, mine, pending and report endpoints."""
from rest_framework import permissions, status, viewsets
from organizations.models import Pharmacy
from ratings.models import Rating, RatingWorkAgain
from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.decorators import action
from organizations.access import user_can_manage_pharmacy
from django.db.models import Avg, Count, Q
from ratings.policy import completed_posted_assignments, has_completed_posted_assignment, ordered_completed_occurrences, occurrence_key
from ratings.events import publish_rating_alert
from ratings.serializers import (
    MyRatingSerializer,
    PendingRatingsSerializer,
    RatingReadSerializer,
    RatingSummarySerializer,
    RatingWriteSerializer,
)


# -----------------------------------------------------------------------------
# Rating 
# -----------------------------------------------------------------------------
class RatingViewSet(viewsets.GenericViewSet):
    """
    Relationship-level ratings (NOT per shift/slot):
      - OWNER_TO_WORKER: owner/org-admin/pharmacy-admin → worker (pharmacist/other staff)
      - WORKER_TO_PHARMACY: worker → pharmacy
    Each relationship can have exactly ONE editable rating.
    """
    permission_classes = [permissions.IsAuthenticated]
    queryset = Rating.objects.all()

    def get_serializer_class(self):
        return RatingReadSerializer if self.action in ["list", "retrieve"] else RatingWriteSerializer

    # ---------- helpers ----------
    def _user_controls_pharmacy(self, user, pharmacy: Pharmacy) -> bool:
        return user_can_manage_pharmacy(user, pharmacy)

    def _controlled_pharmacy_ids(self, rater):
        """Current capable manager scope, including explicit regional assignments."""
        candidates = Pharmacy.objects.filter(
            Q(owner__user=rater)
            | Q(admin_assignments__user=rater, admin_assignments__is_active=True)
            | Q(organization__memberships__user=rater)
        ).select_related('owner__user').distinct()
        return {pharmacy.pk for pharmacy in candidates if user_can_manage_pharmacy(rater, pharmacy)}

    def _has_completed_relationship_owner_to_worker(self, rater, worker_user) -> bool:
        return has_completed_posted_assignment(
            user=worker_user, shift__pharmacy_id__in=self._controlled_pharmacy_ids(rater),
        )

    def _has_completed_relationship_worker_to_pharmacy(self, worker, pharmacy: Pharmacy) -> bool:
        """
        True if the worker has at least one completed assignment at the pharmacy.
        """
        return has_completed_posted_assignment(user=worker, shift__pharmacy=pharmacy)


    # ---------- create (upsert) ----------
    @transaction.atomic
    def create(self, request, *args, **kwargs):
        """
        Create or update a rating:
        - OWNER_TO_WORKER: Owner → Worker
        - WORKER_TO_PHARMACY: Worker → Pharmacy
        """
        ser = RatingWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        user = request.user

        # Serialize legacy rating writes with occurrence-specific feedback writes.
        type(user).objects.select_for_update().get(pk=user.pk)
        direction = data["direction"]
        stars = data["stars"]
        comment = data.get("comment", "")

        if direction == Rating.Direction.OWNER_TO_WORKER:
            worker = data["ratee_user"]
            # eligibility: rater controls at least one pharmacy where this worker completed >=1 assignment
            if not self._has_completed_relationship_owner_to_worker(user, worker):
                return Response(
                    {"detail": "You can only rate workers who completed a confirmed posted shift at your pharmacy."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            obj, created = Rating.objects.get_or_create(
                rater_user=user,
                ratee_user=worker,
                direction=direction,
                defaults={"stars": stars, "comment": comment},
            )
            changed = not created and (obj.stars != stars or obj.comment != comment)
            if not created:
                if len(ordered_completed_occurrences(user=worker, shift__pharmacy_id__in=self._controlled_pharmacy_ids(user))) > 1:
                    return Response({"detail": "Repeat shifts use the would-work-again question."}, status=409)
                if changed:
                    obj.stars = stars
                    obj.comment = comment
                    obj.save(update_fields=["stars", "comment", "updated_at"])
            if created or changed:
                publish_rating_alert(obj, created=created)
            return Response(RatingReadSerializer(obj).data, status=201 if created else 200)

        elif direction == Rating.Direction.WORKER_TO_PHARMACY:
            pharm = data["ratee_pharmacy"]
            # eligibility: worker completed >=1 assignment at this pharmacy
            if not self._has_completed_relationship_worker_to_pharmacy(user, pharm):
                return Response(
                    {"detail": "You can only rate pharmacies where you completed a confirmed posted shift."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            obj, created = Rating.objects.get_or_create(
                rater_user=user,
                ratee_pharmacy=pharm,
                direction=direction,
                defaults={"stars": stars, "comment": comment},
            )
            changed = not created and (obj.stars != stars or obj.comment != comment)
            if not created:
                if len(ordered_completed_occurrences(user=user, shift__pharmacy=pharm)) > 1:
                    return Response({"detail": "Repeat shifts use the would-work-again question."}, status=409)
                if changed:
                    obj.stars = stars
                    obj.comment = comment
                    obj.save(update_fields=["stars", "comment", "updated_at"])
            if created or changed:
                publish_rating_alert(obj, created=created)
            return Response(RatingReadSerializer(obj).data, status=201 if created else 200)

        return Response({"detail": "Invalid direction."}, status=400)

    @action(detail=False, methods=["get", "post"], url_path="work-again")
    @transaction.atomic
    def work_again(self, request):
        """Return the next eligible repeat occurrence, or submit its private answer."""
        source = request.query_params if request.method == "GET" else request.data
        fields = {
            "target_type": serializers.ChoiceField(choices=["worker", "pharmacy"]),
            "target_id": serializers.IntegerField(min_value=1),
        }
        if request.method == "POST":
            fields["assignment_id"] = serializers.IntegerField(min_value=1)
            fields["would_work_again"] = serializers.BooleanField()
        form = serializers.Serializer(data=source)
        for name, field in fields.items():
            form.fields[name] = field
        form.is_valid(raise_exception=True)
        data = form.validated_data
        user = request.user
        if request.method == "POST":
            type(user).objects.select_for_update().get(pk=user.pk)
        if data["target_type"] == "worker":
            rating = Rating.objects.filter(rater_user=user, direction=Rating.Direction.OWNER_TO_WORKER,
                                           ratee_user_id=data["target_id"]).first()
            scope = {"user_id": data["target_id"], "shift__pharmacy_id__in": self._controlled_pharmacy_ids(user)}
        else:
            rating = Rating.objects.filter(rater_user=user, direction=Rating.Direction.WORKER_TO_PHARMACY,
                                           ratee_pharmacy_id=data["target_id"]).first()
            scope = {"user": user, "shift__pharmacy_id": data["target_id"]}
        occurrences = ordered_completed_occurrences(**scope)
        if not occurrences:
            return Response({"detail": "No completed posted shift for this relationship."}, status=403)
        if rating is None:
            if request.method == "GET":
                return Response({"mode": "initial"})
            return Response({"detail": "Complete the first review before repeat feedback."}, status=409)

        repeats = occurrences[1:]
        answered = set(rating.work_again_responses.values_list("occurrence_key", flat=True))
        pending = next((row for row in repeats if occurrence_key(row) not in answered), None)
        if request.method == "GET":
            if pending is None:
                return Response({"mode": "complete"})
            return Response({"mode": "followup", "assignment_id": pending.pk,
                             "date": (pending.slot_date or pending.slot.date).isoformat()})

        requested = next((row for row in repeats if row.pk == data["assignment_id"]), None)
        if requested is None:
            return Response({"detail": "This occurrence is not eligible for repeat feedback."}, status=403)
        prior = rating.work_again_responses.filter(occurrence_key=occurrence_key(requested)).first()
        if prior is not None:
            if prior.would_work_again != data["would_work_again"]:
                return Response({"detail": "Feedback already recorded for this occurrence."}, status=409)
            return Response({"recorded": True}, status=200)
        if pending is None or pending.pk != requested.pk:
            return Response({"detail": "Refresh the next eligible repeat occurrence."}, status=409)
        repeat = RatingWorkAgain.objects.create(rating=rating, occurrence_key=occurrence_key(requested),
                                                assignment_id=requested.pk, would_work_again=data["would_work_again"])
        publish_rating_alert(rating, repeat=repeat)
        return Response({"recorded": True}, status=201)

    @action(detail=False, methods=["get"], url_path="received")
    def received(self, request):
        """Account-owned inbox destination; pharmacy scope is reauthorized now."""
        if 'target_id' in request.query_params or 'target_type' in request.query_params:
            raise serializers.ValidationError({'detail': 'Received ratings use your account or a managed pharmacy.'})
        raw_pharmacy = request.query_params.get('pharmacy_id')
        if raw_pharmacy is None:
            target_type, target_id = 'worker', request.user.pk
            rows = Rating.objects.filter(direction=Rating.Direction.OWNER_TO_WORKER, ratee_user=request.user)
        else:
            pharmacy_id = serializers.IntegerField(min_value=1).run_validation(raw_pharmacy)
            pharmacy = Pharmacy.objects.filter(pk=pharmacy_id).select_related('owner__user').first()
            if pharmacy is None or not user_can_manage_pharmacy(request.user, pharmacy):
                return Response({'detail': 'You cannot view this pharmacy rating inbox.'}, status=403,
                                headers={'Cache-Control': 'no-store'})
            target_type, target_id = 'pharmacy', pharmacy.pk
            rows = Rating.objects.filter(direction=Rating.Direction.WORKER_TO_PHARMACY, ratee_pharmacy=pharmacy)
        summary = rows.aggregate(average=Avg('stars'), count=Count('id'))
        summary['average'] = float(summary['average'] or 0)
        summary.update(RatingWorkAgain.objects.filter(rating__in=rows).aggregate(
            would_work_again_yes=Count('id', filter=Q(would_work_again=True)),
            would_work_again_no=Count('id', filter=Q(would_work_again=False)),
        ))
        if target_type == 'worker':
            from ratings.reliability import public_reliability_summary
            summary['reliability'] = public_reliability_summary(target_id)
        ordered = rows.select_related('rater_user', 'ratee_user', 'ratee_pharmacy').order_by('-updated_at', '-pk')
        page = self.paginate_queryset(ordered)
        if page is not None:
            response = self.get_paginated_response(RatingReadSerializer(page, many=True).data)
        else:
            response = Response({'count': rows.count(), 'next': None, 'previous': None,
                                 'results': RatingReadSerializer(ordered, many=True).data})
        response.data.update({'target_type': target_type, 'target_id': target_id, 'summary': summary})
        response['Cache-Control'] = 'no-store'
        return response

    # ---------- list ----------
    def list(self, request, *args, **kwargs):
        """
        Filter:
          - ?target_type=worker&target_id=<user_id>
          - ?target_type=pharmacy&target_id=<pharmacy_id>
        """
        ttype = request.query_params.get("target_type")
        tid = request.query_params.get("target_id")

        qs = Rating.objects.all()
        if ttype == "worker" and tid:
            qs = qs.filter(direction=Rating.Direction.OWNER_TO_WORKER, ratee_user_id=tid)
        elif ttype == "pharmacy" and tid:
            qs = qs.filter(direction=Rating.Direction.WORKER_TO_PHARMACY, ratee_pharmacy_id=tid)
        else:
            return Response({"detail": "Provide target_type=worker|pharmacy and target_id."}, status=400)

        page = self.paginate_queryset(qs.order_by("-updated_at"))
        if page is not None:
            return self.get_paginated_response(RatingReadSerializer(page, many=True).data)
        return Response(RatingReadSerializer(qs, many=True).data)

    # ---------- summary ----------
    @action(detail=False, methods=["get"], url_path="summary")
    def summary(self, request):
        """
        Returns aggregate rating for a target:
          - ?target_type=worker&target_id=<user_id>
          - ?target_type=pharmacy&target_id=<pharmacy_id>
        """
        ttype = request.query_params.get("target_type")
        tid = request.query_params.get("target_id")
        if not ttype or not tid:
            return Response({"detail": "Provide target_type and target_id."}, status=400)

        tid = serializers.IntegerField(min_value=1).run_validation(tid)

        if ttype == "worker":
            qs = Rating.objects.filter(direction=Rating.Direction.OWNER_TO_WORKER, ratee_user_id=tid)
        elif ttype == "pharmacy":
            qs = Rating.objects.filter(direction=Rating.Direction.WORKER_TO_PHARMACY, ratee_pharmacy_id=tid)
        else:
            return Response({"detail": "Invalid target_type."}, status=400)

        agg = qs.aggregate(average=Avg("stars"), count=Count("id"))
        repeats = RatingWorkAgain.objects.filter(rating__in=qs).aggregate(
            would_work_again_yes=Count("id", filter=Q(would_work_again=True)),
            would_work_again_no=Count("id", filter=Q(would_work_again=False)),
        )
        data = {
            "average": float(agg["average"] or 0.0),
            "count": int(agg["count"] or 0),
            **repeats,
        }
        if ttype == 'worker':
            from ratings.reliability import public_reliability_summary
            data['reliability'] = public_reliability_summary(tid)
        return Response(RatingSummarySerializer(data).data)

    # ---------- my rating ----------
    @action(detail=False, methods=["get"], url_path="mine")
    def mine(self, request):
        """
        Returns the current user's rating (if any) on the given target:
          - ?target_type=worker&target_id=<user_id>
          - ?target_type=pharmacy&target_id=<pharmacy_id>
        """
        user = request.user
        ttype = request.query_params.get("target_type")
        tid = request.query_params.get("target_id")
        if not ttype or not tid:
            return Response({"detail": "Provide target_type and target_id."}, status=400)

        if ttype == "worker":
            obj = Rating.objects.filter(
                direction=Rating.Direction.OWNER_TO_WORKER,
                rater_user=user,
                ratee_user_id=tid,
            ).first()
            direction = Rating.Direction.OWNER_TO_WORKER
        elif ttype == "pharmacy":
            obj = Rating.objects.filter(
                direction=Rating.Direction.WORKER_TO_PHARMACY,
                rater_user=user,
                ratee_pharmacy_id=tid,
            ).first()
            direction = Rating.Direction.WORKER_TO_PHARMACY
        else:
            return Response({"detail": "Invalid target_type."}, status=400)

        payload = {
            "id": obj.id if obj else None,
            "direction": direction,
            "stars": obj.stars if obj else None,
            "comment": obj.comment if obj else "",
        }
        return Response(MyRatingSerializer(payload).data)

    # ---------- pending ----------
    @action(detail=False, methods=["get"], url_path="pending")
    def pending(self, request):
        """
        Lists relationships where the current user is eligible to rate but hasn't yet.
        - workers_to_rate: as an owner/org-admin/pharmacy-admin
        - pharmacies_to_rate: as a worker
        """
        user = request.user

        # Pharmacies the user controls
        pharm_control = self._controlled_pharmacy_ids(user)

        # Workers eligible to rate
        worker_ids = {assignment.user_id for assignment in completed_posted_assignments(
            shift__pharmacy_id__in=pharm_control,
        )}

        already_rated_worker_ids = Rating.objects.filter(
            direction=Rating.Direction.OWNER_TO_WORKER,
            rater_user=user,
        ).values_list("ratee_user_id", flat=True)
        workers_to_rate_ids = set(worker_ids) - set(already_rated_worker_ids)

        # Pharmacies eligible to rate by this worker
        pharm_ids = {assignment.shift.pharmacy_id for assignment in completed_posted_assignments(user=user)}

        already_rated_pharm_ids = Rating.objects.filter(
            direction=Rating.Direction.WORKER_TO_PHARMACY,
            rater_user=user,
        ).values_list("ratee_pharmacy_id", flat=True)
        pharmacies_to_rate_ids = set(pharm_ids) - set(already_rated_pharm_ids)

        return Response(PendingRatingsSerializer({
            "workers_to_rate": list(workers_to_rate_ids),
            "pharmacies_to_rate": list(pharmacies_to_rate_ids),
        }).data)

    @action(detail=True, methods=["post"], url_path="report")
    def report(self, request, pk=None):
        """
        Report a rating received by the current worker or a pharmacy they control.
        One open report per reporter/rating is kept so repeated submissions update
        the reason instead of generating duplicate moderation work.
        """
        from ratings.models import RatingReport

        rating = self.get_object()
        can_report = rating.ratee_user_id == request.user.id
        if not can_report and rating.ratee_pharmacy_id:
            can_report = self._user_controls_pharmacy(request.user, rating.ratee_pharmacy)

        if not can_report:
            return Response(
                {"detail": "You can only report ratings received by you or a pharmacy you control."},
                status=status.HTTP_403_FORBIDDEN,
            )

        reason = str(request.data.get("reason", "")).strip()
        if len(reason) < 10:
            return Response(
                {"detail": "Please provide at least 10 characters explaining the issue."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(reason) > 2000:
            return Response(
                {"detail": "Reason must be 2000 characters or fewer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        report = RatingReport.objects.filter(
            rating=rating,
            reporter=request.user,
            status=RatingReport.Status.OPEN,
        ).first()
        created = report is None
        if report is None:
            report = RatingReport.objects.create(
                rating=rating,
                reporter=request.user,
                reason=reason,
            )
        else:
            report.reason = reason
            report.save(update_fields=["reason", "updated_at"])

        return Response(
            {
                "id": report.id,
                "reference": f"RAT-{report.id:06d}",
                "status": report.status,
                "created": created,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )
