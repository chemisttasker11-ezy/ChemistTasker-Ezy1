import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('billing', '0011_subscription_purchase_receipts')]
    operations = [migrations.CreateModel(name='SubscriptionPaymentReceipt', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('provider_invoice_id', models.CharField(max_length=255, unique=True)),
        ('provider_subscription_id', models.CharField(max_length=255)),
        ('provider_customer_id', models.CharField(max_length=255)),
        ('component', models.CharField(max_length=12)),
        ('amount_paid_cents', models.PositiveBigIntegerField()),
        ('currency', models.CharField(default='aud', max_length=3)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('subscription', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='payment_receipts', to='billing.ownersubscription')),
    ])]
