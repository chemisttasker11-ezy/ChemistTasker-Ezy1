from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('shifts', '0008_shift_posting_template')]

    operations = [
        migrations.AddField(
            model_name='shiftpostingtemplate',
            name='settings',
            field=models.JSONField(default=dict),
        ),
    ]
