from django.db import migrations, models
from django.db.migrations.exceptions import IrreversibleError


class Migration(migrations.Migration):
    dependencies = [('worker_finance', '0008_remove_stale_invoice_record_contenttype')]

    operations = [
        migrations.AddField(model_name='delivery', name='purpose', field=models.CharField(choices=[('invoice', 'Invoice'), ('reminder', 'Reminder')], default='invoice', max_length=16)),
        migrations.AddField(model_name='delivery', name='request_key', field=models.CharField(blank=True, default='', max_length=80)),
        migrations.AddField(model_name='delivery', name='note', field=models.TextField(blank=True, default='')),
        migrations.RemoveConstraint(model_name='delivery', name='finance_delivery_version'),
        migrations.AddConstraint(model_name='delivery', constraint=models.UniqueConstraint(condition=models.Q(purpose='invoice'), fields=('invoice', 'version'), name='finance_delivery_version')),
        migrations.AddConstraint(model_name='delivery', constraint=models.UniqueConstraint(condition=models.Q(purpose='reminder'), fields=('invoice', 'request_key'), name='finance_reminder_request')),
    ]

    def unapply(self, project_state, schema_editor, collect_sql=False):
        raise IrreversibleError('Cannot reverse worker_finance.0009_invoice_reminder_delivery because invoice deliveries and reminders can share an invoice version.')
