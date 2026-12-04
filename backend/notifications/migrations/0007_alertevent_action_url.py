from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('notifications', '0006_alert_foundation')]
    operations = [
        migrations.AddField(
            model_name='alertevent',
            name='action_url',
            field=models.CharField(blank=True, default='', max_length=512),
        ),
    ]
