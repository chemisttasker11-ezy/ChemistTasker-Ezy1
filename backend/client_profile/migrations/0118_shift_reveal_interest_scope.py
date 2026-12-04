from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0117_suspension_repost_credit_release_source')]

    operations = [
        migrations.AddField(
            model_name='shiftprofileaccessaudit', name='resolved_interest_id',
            field=models.PositiveBigIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='shiftprofileaccessaudit', name='revealed_pharmacy_id',
            field=models.PositiveBigIntegerField(blank=True, null=True),
        ),
    ]
