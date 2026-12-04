from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('notifications', '0008_chat_notification_mute')]
    operations = [
        migrations.AddField(
            model_name='alertpreference',
            name='event_overrides',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
