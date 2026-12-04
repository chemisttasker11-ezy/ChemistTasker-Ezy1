from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0094_pharmacy_marketplace_review')]

    operations = [
        migrations.AddField(
            model_name='shiftoffer',
            name='reduced_date_proposal',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
