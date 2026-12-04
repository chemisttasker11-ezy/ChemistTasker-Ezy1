import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('invoicing', '0003_clean_constraint_names'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [migrations.CreateModel(
        name='InvoicePaymentStatusChange',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('invoice_version', models.PositiveIntegerField()),
            ('previous_status', models.CharField(max_length=10)),
            ('next_status', models.CharField(max_length=10)),
            ('source_fingerprint', models.CharField(blank=True, default='', max_length=64)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('actor', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                                        related_name='invoice_payment_status_changes', to=settings.AUTH_USER_MODEL)),
            ('invoice', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                                          related_name='payment_status_changes', to='invoicing.invoice')),
        ],
        options={'ordering': ['-id'], 'constraints': [models.CheckConstraint(
            condition=(models.Q(previous_status='sent', next_status='paid')
                       | models.Q(previous_status='paid', next_status='sent')),
            name='invoice_payment_status_transition',
        )]},
    )]
