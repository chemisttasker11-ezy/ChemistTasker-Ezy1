from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('worker_finance', '0009_invoice_reminder_delivery')]

    operations = [
        migrations.AddField(model_name='payment', name='invoice_version',
                            field=models.PositiveIntegerField(blank=True, null=True)),
        migrations.AddField(model_name='payment', name='notice_fingerprint',
                            field=models.CharField(blank=True, default='', max_length=64)),
    ]
