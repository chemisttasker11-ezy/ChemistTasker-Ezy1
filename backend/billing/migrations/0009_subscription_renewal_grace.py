from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('billing', '0008_shiftpayment_stripe_refund_id')]
    operations = [
        migrations.AddField(model_name='ownersubscription', name='extra_seat_period_end', field=models.DateTimeField(blank=True, null=True)),
        migrations.CreateModel(name='SubscriptionRenewalGrace', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('component', models.CharField(choices=[('base', 'Base'), ('extra_seats', 'Extra seats')], max_length=12)),
            ('provider_subscription_id', models.CharField(max_length=255)),
            ('invoice_id', models.CharField(max_length=255, unique=True)),
            ('invoice_url', models.URLField(blank=True, max_length=2048)),
            ('due_at', models.DateTimeField()), ('grace_until', models.DateTimeField()),
            ('state', models.CharField(choices=[('pending', 'Pending'), ('recovered', 'Recovered'), ('expired', 'Expired'), ('cancelled', 'Cancelled')], default='pending', max_length=12)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('resolved_at', models.DateTimeField(blank=True, null=True)),
            ('subscription', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='renewal_graces', to='billing.ownersubscription')),
        ], options={'indexes': [models.Index(fields=['state', 'grace_until'], name='billing_grace_due')]}),
    ]
