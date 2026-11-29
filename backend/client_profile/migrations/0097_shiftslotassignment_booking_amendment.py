from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0096_suspension_repost_credit')]

    operations = [
        migrations.AddField(
            model_name='shiftslotassignment', name='booking_amendment',
            field=models.JSONField(default=dict, blank=True),
        ),
    ]
