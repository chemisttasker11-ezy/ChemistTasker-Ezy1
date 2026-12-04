from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("support", "0001_admin_action")]
    operations = [
        migrations.AddField(model_name="adminaction", name="selected_references", field=models.JSONField(default=list)),
        migrations.AddField(model_name="adminaction", name="selection_truncated", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="adminaction", name="select_across", field=models.BooleanField(default=False)),
    ]
