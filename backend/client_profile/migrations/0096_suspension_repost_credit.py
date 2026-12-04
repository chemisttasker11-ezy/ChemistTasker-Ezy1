from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0095_shiftoffer_reduced_date_proposal')]

    operations = [
        migrations.CreateModel(
            name='SuspensionRepostCredit',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('pharmacy_id', models.PositiveBigIntegerField()),
                ('shift_id', models.PositiveBigIntegerField()),
                ('slot_id', models.PositiveBigIntegerField()),
                ('work_date', models.DateField()),
                ('cancelled_assignment_id', models.PositiveBigIntegerField(unique=True)),
                ('used_at', models.DateTimeField(blank=True, null=True)),
            ],
            options={'indexes': [models.Index(fields=['shift_id', 'used_at'], name='shift_suspension_repost_open')]},
        ),
    ]
