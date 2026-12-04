from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('billing', '0005_shiftpayment_reconciliation_reason_and_more')]

    operations = [
        migrations.RemoveConstraint(
            model_name='fulfillmentreservation', name='billing_one_active_fulfillment',
        ),
        migrations.AddIndex(
            model_name='fulfillmentreservation',
            index=models.Index(fields=['occurrence_key', 'active'], name='billing_reservation_occ_active'),
        ),
    ]
