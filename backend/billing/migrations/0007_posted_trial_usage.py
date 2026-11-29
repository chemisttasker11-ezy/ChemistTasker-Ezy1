from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('billing', '0006_competing_checkout_reservations')]

    operations = [
        migrations.CreateModel(
            name='PostedTrialUsage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('original_shift_id', models.PositiveBigIntegerField()),
                ('work_date', models.DateField()),
                ('confirmed_at', models.DateTimeField(auto_now_add=True)),
                ('pharmacy', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                    related_name='posted_trial_usage', to='client_profile.pharmacy')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=['pharmacy', 'original_shift_id', 'work_date'],
                                                        name='billing_trial_shift_work_date')],
            },
        ),
    ]
