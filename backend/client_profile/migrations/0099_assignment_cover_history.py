from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0098_goviddeletionjob')]
    operations = [
        migrations.AddField(
            model_name='shift', name='marketplace_posted_at',
            field=models.DateTimeField(blank=True, editable=False, null=True),
        ),
        migrations.AddField(
            model_name='shiftslotassignment', name='cover_released_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AlterUniqueTogether(name='shiftslotassignment', unique_together=set()),
        migrations.AddConstraint(
            model_name='shiftslotassignment',
            constraint=models.UniqueConstraint(
                fields=('slot', 'slot_date'), condition=models.Q(cover_released_at__isnull=True),
                name='unique_current_slot_assignment',
            ),
        ),
    ]
