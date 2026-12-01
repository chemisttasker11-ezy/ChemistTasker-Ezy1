from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0113_chain_owner_account_choice')]
    operations = [migrations.AlterField(model_name='ahpracheck', name='stage', field=models.CharField(
        choices=[(value, value) for value in ('extension', 'bridge', 'scrapingbee', 'scrapling')],
        default='extension', max_length=11))]
