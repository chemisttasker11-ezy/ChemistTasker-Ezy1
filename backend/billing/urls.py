from django.urls import path
from . import views
from . import posting_purchase_views

app_name = 'billing'

urlpatterns = [
    path('posting-purchases/capability/', posting_purchase_views.capability, name='posting_purchase_capability'),
    path('posting-purchases/eligibility/', posting_purchase_views.eligibility, name='posting_purchase_eligibility'),
    path('posting-purchases/quote/', posting_purchase_views.quote, name='posting_purchase_quote'),
    path('posting-purchases/', posting_purchase_views.create, name='posting_purchase_create'),
    path('posting-purchases/requests/<uuid:request_key>/', posting_purchase_views.request_status, name='posting_purchase_request'),
    path('posting-purchases/requests/<uuid:request_key>/resolve/', posting_purchase_views.resolve_request, name='posting_purchase_request_resolve'),
    path('posting-purchases/<uuid:purchase_id>/', posting_purchase_views.status, name='posting_purchase_status'),
    path('posting-purchases/<uuid:purchase_id>/resume/', posting_purchase_views.resume, name='posting_purchase_resume'),
    path('posting-purchases/<uuid:purchase_id>/expire/', posting_purchase_views.expire, name='posting_purchase_expire'),
    path('posting-purchases/<uuid:purchase_id>/attempts/', posting_purchase_views.replace_attempt, name='posting_purchase_replace'),
    path('posting-purchases/<uuid:purchase_id>/recover-publication/', posting_purchase_views.recover_publication, name='posting_purchase_recover_publication'),
    path('posting-purchases/<uuid:purchase_id>/refund/', posting_purchase_views.prepare_refund, name='posting_purchase_refund'),
    path('posting-purchases/<uuid:purchase_id>/refund/submit/', posting_purchase_views.submit_refund, name='posting_purchase_refund_submit'),
    path('subscription/', views.current_subscription, name='current_subscription'),
    path('subscribe/', views.create_subscription_checkout, name='subscribe'),
    path('subscription/seats/', views.update_subscription_seats, name='update_subscription_seats'),
    path('subscription/cancellation/', views.subscription_cancellation, name='subscription_cancellation'),
    path('charge-fulfillment/<int:shift_id>/', views.charge_shift_fulfillment, name='charge_fulfillment'),
    path('charge-fulfillment/<int:shift_id>/preview/', views.preview_shift_fulfillment, name='preview_fulfillment'),
    path('posting-fee-preview/<int:pharmacy_id>/', views.preview_shift_posting_fee, name='preview_posting_fee'),
    path('charge-fulfillment/<int:shift_id>/checkouts/<uuid:checkout_id>/expire/',
         views.expire_fulfillment_checkout, name='expire_fulfillment_checkout'),
    path('charge-fulfillment/<int:shift_id>/checkouts/<uuid:checkout_id>/resume/',
         views.resume_fulfillment_checkout, name='resume_fulfillment_checkout'),
    path('charge-fulfillment/<int:shift_id>/checkouts/<uuid:checkout_id>/status/',
         views.fulfillment_checkout_status, name='fulfillment_checkout_status'),
    path('charge-penalty/<int:shift_id>/', views.charge_penalty, name='charge_penalty'),
    
    # Stripe Webhook
    path('webhook/', views.stripe_webhook, name='stripe_webhook'),
]
