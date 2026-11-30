from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("attendance", "0009_attendanceevent_clock_out_note")]
    operations = [migrations.AddField(model_name="attendanceevent", name="break_kind",
        field=models.CharField(blank=True, default="", max_length=6,
            choices=[("PAID", "Paid break"), ("UNPAID", "Unpaid break")],
            help_text="Explicit worker choice on BREAK_START. Blank preserves legacy unpaid calculation."))]
