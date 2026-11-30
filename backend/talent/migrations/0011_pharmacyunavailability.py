import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('talent', '0010_availabilityofflinechange'),
        ('client_profile', '0103_shift_offer_withdrawal'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='PharmacyUnavailability',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('date', models.DateField()),
                ('start_time', models.TimeField()),
                ('end_time', models.TimeField()),
                ('is_all_day', models.BooleanField(default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('pharmacy', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='client_profile.pharmacy')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['date', 'start_time', 'id'],
                'indexes': [models.Index(fields=['pharmacy', 'user', 'date'], name='talent_unavailable_scope_date')],
                'constraints': [models.UniqueConstraint(fields=('user', 'pharmacy', 'date', 'start_time', 'end_time', 'is_all_day'), name='talent_pharmacy_unavailable_unique')],
            },
        ),
    ]
