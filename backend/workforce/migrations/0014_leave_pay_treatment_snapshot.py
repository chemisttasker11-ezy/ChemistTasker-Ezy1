from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workforce', '0013_timesheet_correction_context')]
    operations = [migrations.AddField(
        model_name='workforceleaverequest', name='pay_treatment_snapshot',
        field=models.JSONField(default=dict, blank=True, editable=False),
    )]
