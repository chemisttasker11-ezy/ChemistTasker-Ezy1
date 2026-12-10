from django import forms
from django.contrib import admin, messages
from django.contrib.admin.helpers import ActionForm
from django.db import transaction
from django.core.exceptions import PermissionDenied
from support.admin_history import ReadOnlyDomainAdminMixin, ReasonActionForm, require_admin_permission
from support.domain_history import record_domain_action

from .cancellation_eligibility import own_booking_payments
from .checkout_reservations import CheckoutConflict, expire_unreconciled_checkout
from .models import FulfillmentCheckout, OwnerSubscription, ShiftPayment


@admin.register(OwnerSubscription)
class OwnerSubscriptionAdmin(ReadOnlyDomainAdminMixin, admin.ModelAdmin):
    list_display = (
        'id',
        'account_type',
        'account_name',
        'billing_contact',
        'status',
        'staff_count',
        'stripe_customer_id',
        'stripe_subscription_id',
        'updated_at',
    )
    list_filter = ('status', 'created_at', 'updated_at')
    search_fields = (
        'owner__email',
        'owner__first_name',
        'owner__last_name',
        'organization__name',
        'billing_contact__email',
        'stripe_customer_id',
        'stripe_subscription_id',
    )
    readonly_fields = ('created_at', 'updated_at')
    autocomplete_fields = ('owner', 'organization', 'billing_contact')

    def account_type(self, obj):
        return 'Organization' if obj.organization_id else 'Owner'

    account_type.short_description = 'Account type'

    def account_name(self, obj):
        if obj.organization_id:
            return obj.organization.name
        if obj.owner_id:
            return obj.owner.get_full_name() or obj.owner.email
        return '-'

    account_name.short_description = 'Billing account'


@admin.register(ShiftPayment)
class ShiftPaymentAdmin(ReadOnlyDomainAdminMixin, admin.ModelAdmin):
    list_display = (
        'id',
        'owner',
        'shift',
        'payment_type',
        'payment_method',
        'status',
        'amount_aud',
        'stripe_payment_intent_id',
        'paid_at',
        'created_at',
    )
    list_filter = ('payment_type', 'payment_method', 'status', 'created_at', 'paid_at')
    search_fields = (
        'owner__email',
        'owner__first_name',
        'owner__last_name',
        'shift__id',
        'stripe_payment_intent_id',
        'stripe_invoice_id',
    )
    readonly_fields = ('created_at', 'paid_at')
    autocomplete_fields = ('owner', 'shift')

    def get_queryset(self, request):
        return super().get_queryset(request).exclude(own_booking_payments(request.user))


class ReconciliationActionForm(ReasonActionForm):
    confirmed_no_provider_payment = forms.BooleanField(required=False,
        label='I checked the provider and confirmed no session or payment exists for the selected attempts')


@admin.register(FulfillmentCheckout)
class FulfillmentCheckoutAdmin(ReadOnlyDomainAdminMixin, admin.ModelAdmin):
    list_display = ('id', 'original_shift_id', 'state', 'stripe_session_id', 'payment', 'expected_amount_cents', 'created_at')
    list_filter = ('state', 'created_at')
    search_fields = ('id', 'original_shift_id', 'stripe_session_id')
    readonly_fields = [field.name for field in FulfillmentCheckout._meta.fields]
    action_form = ReconciliationActionForm
    actions = ('mark_expired_after_reconciliation',)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def has_reconcile_permission(self, request):
        return request.user.is_superuser

    @admin.action(description='Mark expired after manual reconciliation', permissions=['reconcile'])
    def mark_expired_after_reconciliation(self, request, queryset):
        actor = require_admin_permission(request, 'billing.change_fulfillmentcheckout')
        if not actor.is_superuser:
            raise PermissionDenied('Provider reconciliation requires a platform superuser.')
        confirmed = forms.BooleanField(required=False).clean(request.POST.get('confirmed_no_provider_payment'))
        if request.POST.get('history_reason') != 'PROVIDER_RECONCILIATION' or not confirmed:
            self.message_user(request, 'Choose Provider reconciliation completed and confirm that no provider session or payment exists.', messages.ERROR)
            return
        for attempt in queryset:
            try:
                with transaction.atomic():  # Release and its audit entry commit together or not at all.
                    from shifts.models import Shift
                    # Capture before/after under the canonical service's exact
                    # Shift -> checkout ordering, without changing its policy.
                    Shift.objects.select_for_update().filter(pk=attempt.original_shift_id).first()
                    current = FulfillmentCheckout.objects.select_for_update().get(pk=attempt.pk)
                    before = {'state': current.state, 'reservation_count': current.reservations.filter(active=True).count(),
                              'amount_cents': current.expected_amount_cents}
                    expire_unreconciled_checkout(current)
                    current.refresh_from_db()
                    record_domain_action(actor=actor, category='payment', operation='checkout_reconciled_expired',
                        reason_code='PROVIDER_RECONCILIATION', target_type=current._meta.label,
                        target_reference=current.pk, subject_references=[current.actor_id] if current.actor_id else [],
                        before=before, after={'state': current.state, 'reservation_count': current.reservations.filter(active=True).count(),
                                             'amount_cents': current.expected_amount_cents, 'provider_confirmed': True},
                        changed_fields=['state'])
                    self.log_change(request, current, 'Expired after confirmed provider reconciliation; permanent domain history recorded.')
            except CheckoutConflict as error:
                self.message_user(request, f'{attempt.pk}: {error.detail}', messages.ERROR)
                continue
            self.message_user(request, f'{attempt.pk}: expired, reservations released.')
