from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def protect_mapping(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        CREATE FUNCTION shifts_protect_cancellation_replacement() RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'The prepared replacement window is permanent';
            END IF;
            IF (to_jsonb(OLD) - 'actor_id') IS DISTINCT FROM (to_jsonb(NEW) - 'actor_id')
               OR (NEW.actor_id IS DISTINCT FROM OLD.actor_id AND NEW.actor_id IS NOT NULL) THEN
                RAISE EXCEPTION 'The prepared replacement window cannot be rewritten';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER shifts_cancellation_replacement_immutable
        BEFORE UPDATE OR DELETE ON shifts_cancellationreplacementoccurrence
        FOR EACH ROW EXECUTE FUNCTION shifts_protect_cancellation_replacement();
    ''')


def unprotect_mapping(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        DROP TRIGGER IF EXISTS shifts_cancellation_replacement_immutable ON shifts_cancellationreplacementoccurrence;
        DROP FUNCTION IF EXISTS shifts_protect_cancellation_replacement();
    ''')


class Migration(migrations.Migration):
    dependencies = [
        ('shifts', '0005_join_account_intents_worker_approval'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [migrations.CreateModel(
        name='CancellationReplacementOccurrence',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('original_actor_id', models.PositiveBigIntegerField()),
            ('request_key', models.UUIDField()),
            ('snapshot', models.JSONField()),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('actor', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
            ('case', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='replacement_occurrence', to='shifts.bookingcancellation')),
            ('original_occurrence', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='replacement', to='shifts.cancellationoccurrence')),
            ('slot', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='cancellation_replacement', to='client_profile.shiftslot')),
        ],
    ), migrations.RunPython(protect_mapping, unprotect_mapping)]
