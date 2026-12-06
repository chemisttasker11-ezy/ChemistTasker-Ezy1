from django.db import migrations, models
from django.db.migrations.exceptions import IrreversibleError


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

    def unapply(self, project_state, schema_editor, collect_sql=False):
        raise IrreversibleError('Cannot reverse billing.0006_competing_checkout_reservations because active checkout reservations can share an occurrence key.')
