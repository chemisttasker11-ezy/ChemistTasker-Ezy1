from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("workforce", "0012_roster_cover_vacancy")]

    operations = [
        migrations.AddField(model_name="timesheetcorrectionrequest", name="request_key",
                            field=models.UUIDField(blank=True, null=True)),
        migrations.AddField(model_name="timesheetcorrectionrequest", name="request_fingerprint",
                            field=models.CharField(blank=True, max_length=64)),
        migrations.AddField(model_name="timesheetcorrectionrequest", name="context",
                            field=models.JSONField(default=dict)),
        migrations.AddField(model_name="timesheetcorrectionrequest", name="context_fingerprint",
                            field=models.CharField(blank=True, max_length=64)),
        migrations.AddConstraint(model_name="timesheetcorrectionrequest",
            constraint=models.UniqueConstraint(fields=("requested_by", "request_key"),
                                               name="wf_correction_request_key_unique")),
    ]
