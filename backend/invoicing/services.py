"""Invoice generation: preview and create invoices from accepted shifts, recalculate totals, render the PDF."""
import json
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from organizations.models import Pharmacy
from shifts.models import ShiftSlotAssignment
from invoicing.models import Invoice, InvoiceLineItem
from decimal import Decimal, ROUND_HALF_UP
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.template.loader import render_to_string
from weasyprint import HTML
from worker_finance.invoice_bridge import InvalidAssignmentTerms, accepted_gst_on_top_ids, resolve_invoice_assignment_facts


INVOICE_SETTLEMENT_CHANNEL = "INVOICE"
INDEPENDENT_CONTRACTOR_KIND = "INDEPENDENT_CONTRACTOR"


def _invoice_routed_assignments(user, *, shift_ids=None, shift=None, for_update=False):
    qs = ShiftSlotAssignment.objects.filter(
        user=user,
        settlement_channel=INVOICE_SETTLEMENT_CHANNEL,
        engagement_kind=INDEPENDENT_CONTRACTOR_KIND,
        engagement_terms_accepted_at__isnull=False,
    ).select_related("shift", "slot", "shift__pharmacy", "source_offer")
    if shift is not None:
        qs = qs.filter(shift=shift)
    if shift_ids is not None:
        qs = qs.filter(shift_id__in=shift_ids)
    if for_update:
        # ``source_offer`` is optional. Clear eager joins before locking so
        # PostgreSQL does not reject FOR UPDATE on the nullable outer join.
        qs = qs.select_related(None).select_for_update()
    return qs


def validate_internal_invoice_shifts(user, shift_ids, pharmacy_id=None, *, assignments=None):
    requested = {int(value) for value in (shift_ids or [])}
    if not requested:
        raise ValidationError("Select at least one accepted ABN shift to invoice.")

    assignments = list(assignments) if assignments is not None else list(
        _invoice_routed_assignments(user, shift_ids=requested)
    )
    routed_shift_ids = {assignment.shift_id for assignment in assignments}
    missing = sorted(requested - routed_shift_ids)
    if missing:
        raise ValidationError({
            "shift_ids": (
                "Only accepted assignments routed to invoicing can be billed. "
                f"Not invoice-routed for this worker: {missing}."
            )
        })

    if pharmacy_id not in (None, ""):
        pharmacy_id = int(pharmacy_id)
        wrong_pharmacy = sorted({
            assignment.shift_id
            for assignment in assignments
            if assignment.shift.pharmacy_id != pharmacy_id
        })
        if wrong_pharmacy:
            raise ValidationError({
                "pharmacy": f"The selected shifts do not all belong to pharmacy {pharmacy_id}: {wrong_pharmacy}."
            })
    return assignments


def _invoice_line_from_assignment(assignment):
    try:
        facts = resolve_invoice_assignment_facts(assignment)
    except InvalidAssignmentTerms as exc:
        raise ValidationError({exc.field: str(exc)}) from exc
    total = (facts.hours * facts.rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {
        "id": f"{facts.shift_id}-{facts.slot_id}-{facts.occurrence_date}",
        "assignmentId": facts.assignment_id,
        "shiftId": facts.shift_id,
        "shiftSlotId": facts.slot_id,
        "date": str(facts.occurrence_date),
        "start_time": facts.start_time.strftime("%H:%M:%S"),
        "end_time": facts.end_time.strftime("%H:%M:%S"),
        "description": f"{facts.occurrence_date} {facts.start_time.strftime('%H:%M')}-{facts.end_time.strftime('%H:%M')}",
        "category": "ProfessionalServices",
        "category_code": "ProfessionalServices",
        "unit": "Hours",
        "quantity": float(facts.hours),
        "unit_price": float(facts.rate),
        "discount": 0,
        "total": float(total),
        "gst_applicable": facts.gst_registered,
        "super_applicable": facts.super_payable_confirmed,
        "was_modified": False,
        "locked": True,
        "rate_reason": {
            "source": "AcceptedShiftTerms",
            "assignment_id": facts.assignment_id,
            "offer_id": facts.source_offer_id,
            "settlement_channel": assignment.settlement_channel,
        },
    }


def generate_preview_invoice_lines(shift, user):
    assignments = list(
        _invoice_routed_assignments(user, shift=shift).order_by("slot_date", "slot_id", "id")
    )
    if not assignments:
        raise ValidationError(
            "This shift has no accepted ABN assignment routed to invoicing for the current worker."
        )
    return [_invoice_line_from_assignment(assignment) for assignment in assignments]


def _legacy_invoice_amounts(line_items, *, gst_registered, super_rate_snapshot):
    """The existing compatibility arithmetic, without persistence or adoption."""
    non_super = [line for line in line_items if line.category_code != "Superannuation"]
    manual_super = [
        line for line in line_items
        if line.category_code == "Superannuation" and line.was_modified
    ]
    generated_super = [
        line for line in line_items
        if line.category_code == "Superannuation" and not line.was_modified
    ]

    subtotal = sum((line.total for line in non_super), Decimal("0.00")).quantize(Decimal("0.01"))
    gst_base = sum(
        (line.total for line in non_super if line.gst_applicable),
        Decimal("0.00"),
    )
    gst_amount = (
        (gst_base * Decimal("0.10")).quantize(Decimal("0.01"))
        if gst_registered
        else Decimal("0.00")
    )

    if manual_super:
        super_amount = sum((line.total for line in manual_super), Decimal("0.00")).quantize(Decimal("0.01"))
    else:
        super_base = sum(
            (line.total for line in non_super if line.super_applicable),
            Decimal("0.00"),
        )
        super_amount = (
            super_base * (super_rate_snapshot / Decimal("100"))
        ).quantize(Decimal("0.01"))

    return {
        "subtotal": subtotal,
        "gst_amount": gst_amount,
        "super_amount": super_amount,
        # Super remains a separate contribution, outside worker payable.
        "total": (subtotal + gst_amount).quantize(Decimal("0.01")),
    }, manual_super, generated_super


def _generated_super_values(super_amount):
    return {
        "description": "Superannuation", "category_code": "Superannuation",
        "unit": "Lump Sum", "quantity": Decimal("1.00"),
        "unit_price": super_amount, "discount": Decimal("0.00"),
        "total": super_amount, "gst_applicable": False, "super_applicable": False,
        "is_manual": True, "was_modified": False,
    }


def recalculate_invoice_totals(invoice, *, ensure_generated_super_line=True):
    amounts, manual_super, generated_super = _legacy_invoice_amounts(
        list(invoice.line_items.all().order_by("id")),
        gst_registered=invoice.gst_registered,
        super_rate_snapshot=invoice.super_rate_snapshot,
    )
    super_amount = amounts["super_amount"]
    if manual_super:
        for line in generated_super:
            line.delete()
    else:
        if ensure_generated_super_line:
            primary = generated_super[0] if generated_super else None
            for extra in generated_super[1:]:
                extra.delete()
            if super_amount > 0:
                if primary is None:
                    InvoiceLineItem.objects.create(
                        invoice=invoice,
                        **_generated_super_values(super_amount),
                    )
                else:
                    primary.description = "Superannuation"
                    primary.quantity = Decimal("1.00")
                    primary.unit_price = super_amount
                    primary.discount = Decimal("0.00")
                    primary.total = super_amount
                    primary.gst_applicable = False
                    primary.super_applicable = False
                    primary.is_manual = True
                    primary.save(update_fields=[
                        "description", "quantity", "unit_price", "discount", "total",
                        "gst_applicable", "super_applicable", "is_manual",
                    ])
            elif primary is not None:
                primary.delete()

    for field, amount in amounts.items():
        setattr(invoice, field, amount)
    invoice.save(update_fields=list(amounts))
    return invoice


def _internal_invoice_source_snapshot(assignments):
    return {
        "version": 1,
        "source": "INTERNAL_ABN_SHIFT_ASSIGNMENTS",
        "assignment_ids": [assignment.id for assignment in assignments],
        "shift_ids": sorted({assignment.shift_id for assignment in assignments}),
        "accepted_terms": [
            {
                "assignment_id": assignment.id,
                "source_offer_id": assignment.source_offer_id,
                "settlement_channel": assignment.settlement_channel,
                "engagement_kind": assignment.engagement_kind,
                "accepted_at": (
                    assignment.engagement_terms_accepted_at.isoformat()
                    if assignment.engagement_terms_accepted_at
                    else None
                ),
                "terms": assignment.engagement_terms_snapshot or {},
            }
            for assignment in assignments
        ],
    }


def _invoice_issuer_profile(user):
    try:
        return PharmacistOnboarding.objects.get(user=user)
    except PharmacistOnboarding.DoesNotExist:
        try:
            return OtherStaffOnboarding.objects.get(user=user)
        except OtherStaffOnboarding.DoesNotExist:
            # Invoices are issued from a worker's own ABN/bank profile. Owners and
            # organisation staff receive invoices; they have no issuer profile.
            raise ValidationError({
                "issuer": "Invoices are issued from a pharmacist or other-staff profile; this account has none."
            })


def _validate_unbilled_assignments(assignments):
    already_invoiced = (
        InvoiceLineItem.objects
        .filter(
            source_assignment_id__in=[assignment.id for assignment in assignments],
            category_code="ProfessionalServices",
        )
        .select_related("invoice", "source_assignment")
        .first()
    )
    if already_invoiced:
        raise ValidationError({
            "shift_ids": (
                f"Assignment {already_invoiced.source_assignment_id} is already billed "
                f"on invoice #{already_invoiced.invoice_id}."
            )
        })


def resolve_generation_gst_ids(assignments, issuer_abn):
    try:
        return accepted_gst_on_top_ids(
            ((assignment.pk, assignment.engagement_terms_snapshot or {}) for assignment in assignments),
            issuer_abn,
        )
    except InvalidAssignmentTerms as exc:
        raise ValidationError({exc.field: str(exc)}) from None


def _generation_line_values(assignments, custom_lines, *, external, gst_registered, agreed_gst_ids):
    """Rebuild authoritative source rows, then prepare the existing custom rows."""
    effective_lines = []
    if not external:
        effective_lines.extend(
            (_invoice_line_from_assignment(assignment), "assignment", None)
            for assignment in assignments
        )
    for index, line in enumerate(custom_lines):
        category = line.get("category_code") or line.get("category") or "ProfessionalServices"
        if not external and category == "ProfessionalServices":
            continue
        effective_lines.append((line, "custom", index))

    assignment_by_id = {assignment.id: assignment for assignment in assignments}
    for line, origin, custom_index in effective_lines:
        category_code = line.get("category_code") or line.get("category") or "ProfessionalServices"
        qty = Decimal(str(line.get("quantity", 0)))
        rate = Decimal(str(line.get("unit_price", 0)))
        discount = Decimal(str(line.get("discount", 0))) / Decimal("100")
        if not external and category_code == "ProfessionalServices":
            # Source amounts already use the accepted-assignment rounding rule.
            total = Decimal(str(line["total"]))
        else:
            total = (qty * rate * (1 - discount)).quantize(Decimal("0.01"))
        shift_id = line.get("shiftId") or line.get("shift_id")
        assignment_id = line.get("assignmentId") or line.get("assignment_id")
        source_assignment = assignment_by_id.get(int(assignment_id)) if assignment_id else None
        yield {
            "shift_id": shift_id if shift_id else None,
            "source_assignment": source_assignment,
            "description": line.get("description", ""),
            "category_code": category_code,
            "unit": line.get("unit", "Item"),
            "quantity": qty, "unit_price": rate,
            "discount": discount * Decimal("100"), "total": total,
            "gst_applicable": (
                (source_assignment is not None and source_assignment.pk in agreed_gst_ids)
                or ((gst_registered or not agreed_gst_ids) and line.get("gst_applicable", True))
            ),
            "super_applicable": line.get("super_applicable", True),
            "is_manual": external or category_code != "ProfessionalServices",
            "was_modified": external or category_code != "ProfessionalServices",
        }, {**line, "origin": origin, "custom_index": custom_index}


def generate_invoice_from_shifts(
    user,
    pharmacy_id=None,
    shift_ids=None,
    custom_lines=None,
    external=False,
    billing_data=None,
    due_date=None,
):
    billing_data = billing_data or {}
    custom_lines = list(custom_lines or [])
    ob = _invoice_issuer_profile(user)

    gst_registered = billing_data.get("gst_registered", False)
    if isinstance(gst_registered, str):
        gst_registered = gst_registered.lower() in ["true", "1", "yes"]

    raw_shift_ids = billing_data.get("shift_ids", shift_ids)
    if raw_shift_ids:
        shift_ids = json.loads(raw_shift_ids) if isinstance(raw_shift_ids, str) else list(raw_shift_ids)
    else:
        shift_ids = []

    external = billing_data.get("external", external)
    if isinstance(external, str):
        external = external.lower() in ["true", "1", "yes"]

    try:
        with transaction.atomic():
            locked_assignments = []
            if not external:
                # Match finance Save/adoption: worker -> assignments -> invoice.
                # The opposite order deadlocks concurrent legacy and finance saves.
                user.__class__.objects.select_for_update().get(pk=user.pk)
                locked_assignments = list(
                    _invoice_routed_assignments(
                        user,
                        shift_ids=shift_ids,
                        for_update=True,
                    ).order_by("shift_id", "slot_date", "slot_id", "id")
                )
                validate_internal_invoice_shifts(
                    user,
                    shift_ids,
                    pharmacy_id=pharmacy_id,
                    assignments=locked_assignments,
                )
                _validate_unbilled_assignments(locked_assignments)

            agreed_gst_ids = resolve_generation_gst_ids(locked_assignments, ob.abn)
            invoice = Invoice.objects.create(
                user=user,
                external=external,
                issuer_first_name=user.first_name,
                issuer_last_name=user.last_name,
                issuer_abn=ob.abn or "",
                issuer_email=user.email,
                gst_registered=gst_registered or bool(agreed_gst_ids),
                super_fund_name=billing_data.get("super_fund_name", ""),
                super_usi=billing_data.get("super_usi", ""),
                super_member_number=billing_data.get("super_member_number", ""),
                super_rate_snapshot=Decimal(str(billing_data["super_rate_snapshot"])),
                bank_account_name=billing_data["bank_account_name"],
                bsb=billing_data["bsb"],
                account_number=billing_data["account_number"],
                cc_emails=billing_data.get("cc_emails", ""),
                due_date=due_date,
                source_snapshot=(
                    _internal_invoice_source_snapshot(locked_assignments)
                    if not external
                    else {
                        "version": 1,
                        "source": "EXTERNAL_CUSTOMER",
                        "line_count": len(custom_lines),
                    }
                ),
            )

            if not external:
                pharmacy = Pharmacy.objects.get(pk=pharmacy_id)
                invoice.pharmacy = pharmacy
                invoice.pharmacy_name_snapshot = pharmacy.name
                parts = [
                    getattr(pharmacy, "street_address", None),
                    getattr(pharmacy, "suburb", None),
                    getattr(pharmacy, "state", None),
                    getattr(pharmacy, "postcode", None),
                ]
                invoice.pharmacy_address_snapshot = ", ".join([str(p).strip() for p in parts if p])
                invoice.pharmacy_abn_snapshot = pharmacy.abn

                first_shift = locked_assignments[0].shift
                if first_shift.created_by:
                    invoice.bill_to_first_name = first_shift.created_by.first_name
                    invoice.bill_to_last_name = first_shift.created_by.last_name
                    invoice.bill_to_email = first_shift.created_by.email
            else:
                invoice.custom_bill_to_name = billing_data.get("custom_bill_to_name", "")
                invoice.custom_bill_to_address = billing_data.get("custom_bill_to_address", "")
                invoice.bill_to_email = billing_data.get("bill_to_email", "")
                invoice.bill_to_abn = billing_data.get("bill_to_abn", "")
            invoice.save()

            for values, _ in _generation_line_values(
                locked_assignments, custom_lines, external=external,
                gst_registered=gst_registered, agreed_gst_ids=agreed_gst_ids,
            ):
                InvoiceLineItem.objects.create(invoice=invoice, **values)

            recalculate_invoice_totals(invoice)
            if not external:
                # The newer finance workspace wraps the same canonical invoice;
                # it does not create a second invoice or duplicate the accepted work.
                from rest_framework.exceptions import ValidationError as DRFValidationError
                from worker_finance.invoice_bridge import adopt_generated_internal_invoice
                try:
                    invoice = adopt_generated_internal_invoice(user, invoice)
                except DRFValidationError as exc:
                    raise ValidationError({"finance_workspace": str(exc.detail)}) from exc
            return invoice
    except IntegrityError as exc:
        raise ValidationError({
            "shift_ids": "One or more accepted shift assignments were invoiced concurrently. Refresh the invoice list before trying again."
        }) from exc


def render_invoice_to_pdf(invoice):
    line_items = invoice.line_items.all().order_by("id")
    transportation = sum(
        (line.total for line in line_items if line.category_code == "Transportation"),
        Decimal("0.00"),
    )
    accommodation = sum(
        (line.total for line in line_items if line.category_code == "Accommodation"),
        Decimal("0.00"),
    )
    context = {
        "invoice": invoice,
        "line_items": line_items,
        "subtotal": invoice.subtotal,
        "transportation": transportation,
        "accommodation": accommodation,
        "gst": invoice.gst_amount,
        "super_amount": invoice.super_amount,
        "grand_total": invoice.total,
    }
    html_string = render_to_string("invoices/invoice_pdf.html", context)
    pdf_bytes = HTML(string=html_string, base_url=None).write_pdf()
    return pdf_bytes
