from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('billing', '0017_cancellation_bundle_refund')]

    operations = [
        migrations.AddField(
            model_name='shiftpayment',
            name='reconciliation_opened_at',
            field=models.DateTimeField(
                blank=True,
                null=True,
                editable=False,
                help_text="Start of the latest reconciliation episode; unknown on legacy flags.",
            ),
        ),
    ]
