from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("workforce", "0010_roster_shift_republish_audit")]

    operations = [
        migrations.AddField(
            model_name="workforceleaverequest",
            name="staffing_decisions",
            field=models.JSONField(default=list, blank=True),
        ),
    ]
