from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('talent', '0012_availabilityreview')]
    operations = [migrations.AddField(model_name='availabilityreview', name='last_changed_at',
                                     field=models.DateTimeField(blank=True, null=True))]
