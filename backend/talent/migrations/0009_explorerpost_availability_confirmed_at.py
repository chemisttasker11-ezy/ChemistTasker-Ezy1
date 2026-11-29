from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('talent', '0008_explorerpost_renewed_at')]
    operations = [
        migrations.AddField(
            model_name='explorerpost',
            name='availability_confirmed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
