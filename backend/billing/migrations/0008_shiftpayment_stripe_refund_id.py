from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('billing', '0007_posted_trial_usage')]

    operations = [
        migrations.AddField(
            model_name='shiftpayment',
            name='stripe_refund_id',
            field=models.CharField(blank=True, max_length=255),
        ),
    ]
