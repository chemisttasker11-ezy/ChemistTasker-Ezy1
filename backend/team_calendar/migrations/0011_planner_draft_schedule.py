from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('team_calendar', '0010_worknotechecklistitem_worknotechecklistcompletion')]

    operations = [
        migrations.AddField(model_name='worknote', name='due_time', field=models.TimeField(blank=True, null=True)),
        migrations.AddField(model_name='worknote', name='requires_on_duty_pharmacist', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='calendarworkdraft', name='due_time', field=models.TimeField(blank=True, null=True)),
        migrations.AddField(model_name='calendarworkdraft', name='recurrence', field=models.JSONField(blank=True, null=True)),
        migrations.AddField(model_name='calendarworkdraft', name='notify_on_shift_start', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='calendarworkdraft', name='requires_on_duty_pharmacist', field=models.BooleanField(default=False)),
        migrations.CreateModel(
            name='CalendarWorkOccurrenceOverride',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('date', models.DateField()),
                ('assignee_ids', models.JSONField(default=list)),
                ('replacement_note_id', models.PositiveBigIntegerField()),
                ('series', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                                             related_name='occurrence_overrides', to='team_calendar.worknote')),
            ],
            options={'constraints': [models.UniqueConstraint(fields=('series', 'date'), name='calendar_occurrence_unique_override')]},
        ),
    ]
