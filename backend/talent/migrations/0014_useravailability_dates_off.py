from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('talent', '0013_availabilityreview_last_changed_at')]
    operations = [
        migrations.AddField(model_name='useravailability', name='is_unavailable',
            field=models.BooleanField(default=False, help_text='A whole date off overrides saved regular availability.')),
        migrations.AddConstraint(model_name='useravailability', constraint=models.UniqueConstraint(
            fields=('user', 'date'), condition=models.Q(is_unavailable=True), name='talent_unique_user_date_off')),
        migrations.AddConstraint(model_name='useravailability', constraint=models.CheckConstraint(
            condition=(models.Q(is_unavailable=False) | models.Q(is_all_day=True, is_recurring=False,
                notify_new_shifts=False, recurring_days=[], recurring_end_date__isnull=True)),
            name='talent_date_off_is_whole_date')),
    ]
