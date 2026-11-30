import client_profile.fields
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('billing', '0012_subscription_payment_receipts'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.CreateModel(name='AccountFinancialIdentity', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('identity_json', client_profile.fields.EncryptedTextField(editable=False)),
        ('record_classes', models.JSONField(default=list, editable=False)),
        ('basis', models.CharField(default='D59_GM26_Q40', editable=False, max_length=24)),
        ('required_years', models.PositiveSmallIntegerField(default=7, editable=False)),
        ('clock_status', models.CharField(default='OWNER_DECISION_PENDING', editable=False, max_length=32)),
        ('captured_at', models.DateTimeField(auto_now_add=True)),
        ('user', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT,
            related_name='retained_financial_identity', to=settings.AUTH_USER_MODEL)),
    ])]
