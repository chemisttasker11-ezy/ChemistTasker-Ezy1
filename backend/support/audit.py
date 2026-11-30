"""Administration request adapter; business decisions stay in their domains."""
import re

from django import forms

from support.models import AdminAction


_IDENTIFIER = re.compile(r"^[a-zA-Z0-9_.:-]{1,160}$")
_OBJECT_REFERENCE = re.compile(r"^(?:[0-9]{1,20}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$")


def _identifier(value):
    value = str(value or "")
    return value if _IDENTIFIER.fullmatch(value) else ""


def prepare_admin_action(request, *, view):
    """Freeze identity and permitted metadata before logout or account changes."""
    match = getattr(request, "resolver_match", None)
    model_admin = getattr(view, "__self__", None)
    model = getattr(model_admin, "model", None)
    target_type = model._meta.label if model is not None else ""
    route_name = _identifier(getattr(match, "url_name", ""))
    raw_reference = str((getattr(match, "kwargs", {}) or {}).get("object_id") or "")
    target_reference = raw_reference if _OBJECT_REFERENCE.fullmatch(raw_reference) else ""
    actions = getattr(model_admin, "get_actions", lambda request: {})(request)
    # Match Django ModelAdmin.response_action: top/bottom selectors are a list,
    # and the clicked submit button chooses the indexed action.
    try:
        action_index = int(request.POST.get("index", 0))
    except (ValueError, TypeError):
        action_index = 0
    try:
        submitted_action = request.POST.getlist("action")[action_index]
    except IndexError:
        # response_action leaves the copied QueryDict untouched in this case;
        # its ChoiceField therefore receives the last submitted action value.
        submitted_action = request.POST.get("action", "")
    # Only a registered action name is retained; arbitrary form input is not.
    action_name = submitted_action if submitted_action in actions else ""
    selected = sorted(set(request.POST.getlist("_selected_action"))) if action_name else []
    references = [value for value in selected if _OBJECT_REFERENCE.fullmatch(value)]
    return dict(
        actor_reference=str(request.user.pk),
        actor_was_superuser=request.user.is_superuser,
        operation=route_name or _identifier(getattr(view, "__name__", "admin_request")),
        target_type=target_type,
        target_reference=target_reference,
        action_name=action_name,
        selected_count=len(selected),
        selected_references=references[:1000],
        selection_truncated=len(references) > 1000,
        select_across=bool(action_name and forms.BooleanField(required=False).clean(request.POST.get("select_across"))),
    )


def record_admin_request(*, metadata, status):
    """Persist safe request metadata in the action's database transaction.

    References describe requested targets, not a claim each target was changed.
    Domain-specific records preserve authorized reasons and before/after facts.
    No raw URL, search term, request body, names, passwords or tokens are copied.
    """
    return AdminAction.objects.create(**metadata, response_status=status)
