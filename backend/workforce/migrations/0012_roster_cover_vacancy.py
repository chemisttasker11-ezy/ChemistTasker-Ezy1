from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('client_profile', '0099_assignment_cover_history'),
        ('workforce', '0011_leave_staffing_decisions'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.CreateModel(
        name='RosterCoverVacancy',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('work_date', models.DateField()),
            ('status', models.CharField(choices=[('OPEN', 'Open'), ('FILLED', 'Filled')], default='OPEN', max_length=12)),
            ('audience', models.CharField(default='FULL_PART_TIME', max_length=20)),
            ('original_terms', models.JSONField(default=dict)),
            ('opened_at', models.DateTimeField(auto_now_add=True)),
            ('filled_at', models.DateTimeField(blank=True, null=True)),
            ('filled_terms', models.JSONField(default=dict)),
            ('original_assignment', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='cover_vacancy', to='client_profile.shiftslotassignment')),
            ('shift', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='roster_cover_vacancies', to='client_profile.shift')),
            ('slot', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='roster_cover_vacancies', to='client_profile.shiftslot')),
            ('leave', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to='workforce.workforceleaverequest')),
            ('opened_by', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
            ('filled_assignment', models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='filled_roster_vacancy', to='client_profile.shiftslotassignment')),
        ],
        options={'constraints': [models.UniqueConstraint(condition=models.Q(status='OPEN'), fields=('slot', 'work_date'), name='unique_open_roster_cover')]},
    )]
