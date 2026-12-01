import uuid

from django.db import migrations, models
from django.utils import timezone


def protect_history(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        CREATE FUNCTION shifts_protect_account_intent_closure() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'Account intent closure history is permanent and append-only';
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER shifts_account_intent_closure_immutable
        BEFORE UPDATE OR DELETE ON shifts_shiftaccountintentclosure
        FOR EACH ROW EXECUTE FUNCTION shifts_protect_account_intent_closure();
    ''')


def unprotect_history(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute('''
        DROP TRIGGER IF EXISTS shifts_account_intent_closure_immutable ON shifts_shiftaccountintentclosure;
        DROP FUNCTION IF EXISTS shifts_protect_account_intent_closure();
    ''')


class Migration(migrations.Migration):
    dependencies = [('shifts', '0002_protect_cancellation_action_history')]
    operations = [
        migrations.CreateModel(
            name='ShiftAccountIntentClosure',
            fields=[
                ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ('request_id', models.UUIDField()),
                ('subject_reference', models.PositiveBigIntegerField(db_index=True)),
                ('worker_reference', models.PositiveBigIntegerField()),
                ('shift_reference', models.PositiveBigIntegerField()),
                ('pharmacy_reference', models.PositiveBigIntegerField()),
                ('intent_kind', models.CharField(max_length=16, choices=[('INTEREST', 'Application'), ('OFFER', 'Offer'),
                                                                          ('COUNTER_OFFER', 'Counter offer')])),
                ('intent_reference', models.PositiveBigIntegerField()),
                ('previous_state', models.CharField(max_length=32)),
                ('next_state', models.CharField(max_length=32)),
                ('reason_code', models.CharField(max_length=32, default='ACCOUNT_CLOSURE')),
                ('created_at', models.DateTimeField(default=timezone.now, editable=False)),
            ],
            options={'ordering': ('created_at', 'pk'), 'constraints': [models.UniqueConstraint(
                fields=('intent_kind', 'intent_reference'), name='account_intent_closed_once')]},
        ),
        migrations.RunPython(protect_history, unprotect_history),
    ]
