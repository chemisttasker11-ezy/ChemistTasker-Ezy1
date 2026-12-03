from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("client_profile", "0115_regional_escalation_policy")]

    operations = [
        migrations.AddField(
            model_name="pharmacy",
            name="marketplace_rereview_required_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
