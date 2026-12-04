from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("workforce", "0019_leave_corrections_dated_hours"),
    ]

    operations = [
        migrations.CreateModel(
            name="TimesheetDetailReadAudit",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("actor_id", models.PositiveBigIntegerField()),
                ("pharmacy_id", models.PositiveBigIntegerField()),
                ("timesheet_id", models.PositiveBigIntegerField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "default_permissions": (),
                "indexes": [models.Index(fields=["pharmacy_id", "created_at"], name="wf_ts_detail_read_site_time")],
            },
        ),
    ]
