from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("attendance", "0008_workershiftevidence")]

    operations = [
        migrations.AddField(
            model_name="attendanceevent",
            name="clock_out_note",
            field=models.TextField(blank=True, default="", max_length=1000),
        ),
    ]
