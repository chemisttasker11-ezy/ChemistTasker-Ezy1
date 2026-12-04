from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0115_regional_escalation_policy')]

    operations = [
        migrations.AddField(
            model_name='shift',
            name='widening_notice_choices',
            field=models.JSONField(default=dict, blank=True),
        ),
    ]
