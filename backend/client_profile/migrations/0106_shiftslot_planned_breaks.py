from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0105_shift_opportunity_closure')]
    operations = [migrations.AddField(model_name='shiftslot', name='planned_breaks',
        field=models.JSONField(blank=True, default=list,
            help_text='Optional scheduled PAID 10-minute and UNPAID 30-minute roster breaks. Separate from recorded attendance.'))]
