from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('talent', '0007_pitchcreaterequest')]
    operations = [
        migrations.AddField(
            model_name='explorerpost',
            name='renewed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
