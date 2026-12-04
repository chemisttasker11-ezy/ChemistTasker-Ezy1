from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("users", "0011_account_lifecycle")]

    operations = [
        migrations.AddField(
            model_name="devicetoken",
            name="session_id",
            field=models.CharField(blank=True, max_length=255, null=True),
        ),
    ]
