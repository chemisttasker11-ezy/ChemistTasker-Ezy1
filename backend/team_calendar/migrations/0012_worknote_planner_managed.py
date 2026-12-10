from django.db import migrations, models


def identify_published_planner_work(apps, schema_editor):
    drafts = apps.get_model('team_calendar', 'CalendarWorkDraft').objects.using(schema_editor.connection.alias)
    notes = apps.get_model('team_calendar', 'WorkNote').objects.using(schema_editor.connection.alias)
    notes.filter(pk__in=drafts.filter(published_note_id__isnull=False).values('published_note_id')).update(planner_managed=True)


class Migration(migrations.Migration):
    dependencies = [('team_calendar', '0011_planner_draft_schedule')]

    operations = [
        migrations.AddField(model_name='worknote', name='planner_managed', field=models.BooleanField(default=False)),
        migrations.RunPython(identify_published_planner_work, migrations.RunPython.noop),
    ]
