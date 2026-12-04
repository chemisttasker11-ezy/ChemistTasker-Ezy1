from django.db import migrations


def protect_history(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        CREATE FUNCTION shifts_protect_cancellation_action() RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'Cancellation action history is permanent';
            END IF;
            IF (to_jsonb(OLD) - 'actor_id' - 'private_evidence') IS DISTINCT FROM
               (to_jsonb(NEW) - 'actor_id' - 'private_evidence')
               OR (NEW.actor_id IS DISTINCT FROM OLD.actor_id AND NEW.actor_id IS NOT NULL)
               OR (NEW.private_evidence IS DISTINCT FROM OLD.private_evidence AND NEW.private_evidence <> '') THEN
                RAISE EXCEPTION 'Cancellation action history cannot be rewritten';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER shifts_cancellation_action_immutable
        BEFORE UPDATE OR DELETE ON shifts_cancellationaction
        FOR EACH ROW EXECUTE FUNCTION shifts_protect_cancellation_action();
    ''')


def unprotect_history(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        DROP TRIGGER IF EXISTS shifts_cancellation_action_immutable ON shifts_cancellationaction;
        DROP FUNCTION IF EXISTS shifts_protect_cancellation_action();
    ''')


class Migration(migrations.Migration):
    dependencies = [('shifts', '0001_booking_cancellation')]
    operations = [migrations.RunPython(protect_history, unprotect_history)]
