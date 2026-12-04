import uuid

from django.db import migrations, models
import django.utils.timezone


def protect_history(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute("""
        CREATE FUNCTION support_reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Administration history is append-only' USING ERRCODE = '55000'; END;
        $$
    """)
    for name in ("AdminAction", "DomainAction"):
        table = schema_editor.quote_name(apps.get_model("support", name)._meta.db_table)
        schema_editor.execute(f"CREATE TRIGGER support_history_immutable BEFORE UPDATE OR DELETE ON {table} "
                              "FOR EACH ROW EXECUTE FUNCTION support_reject_history_mutation()")


def unprotect_history(apps, schema_editor):
    if apps.get_model("support", "DomainAction").objects.using(schema_editor.connection.alias).exists():
        from django.db.migrations.exceptions import IrreversibleError
        raise IrreversibleError("Keep permanent domain history during rollback; roll back application code without dropping this table.")
    if schema_editor.connection.vendor != "postgresql":
        return
    for name in ("AdminAction", "DomainAction"):
        table = schema_editor.quote_name(apps.get_model("support", name)._meta.db_table)
        schema_editor.execute(f"DROP TRIGGER IF EXISTS support_history_immutable ON {table}")
    schema_editor.execute("DROP FUNCTION IF EXISTS support_reject_history_mutation()")


class Migration(migrations.Migration):
    dependencies = [("support", "0002_admin_action_selection")]
    operations = [
        migrations.CreateModel(
            name="DomainAction",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("event_key", models.CharField(max_length=160, unique=True)),
                ("occurred_at", models.DateTimeField(default=django.utils.timezone.now, editable=False, db_index=True)),
                ("actor_reference", models.CharField(max_length=64)),
                ("category", models.CharField(max_length=32, db_index=True)),
                ("operation", models.CharField(max_length=80)),
                ("reason_code", models.CharField(max_length=48)),
                ("target_type", models.CharField(max_length=100)),
                ("target_reference", models.CharField(max_length=64)),
                ("subject_references", models.JSONField(default=list)),
                ("before", models.JSONField(default=dict)),
                ("after", models.JSONField(default=dict)),
                ("changed_fields", models.JSONField(default=list)),
            ],
            options={"ordering": ("occurred_at", "id"), "default_permissions": ("view",),
                     "permissions": (("export_domainaction", "Export affected account case history"),),
                     "indexes": [models.Index(fields=("target_type", "target_reference"), name="support_domain_case_idx")]},
        ),
        migrations.RunPython(protect_history, unprotect_history),
    ]
