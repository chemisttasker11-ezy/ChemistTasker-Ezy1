from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('chat', '0006_full_emoji_reactions')]
    operations = [
        migrations.AddField(
            model_name='message', name='reaction_revision',
            field=models.PositiveBigIntegerField(default=0),
        ),
    ]
