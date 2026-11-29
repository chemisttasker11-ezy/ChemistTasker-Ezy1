from django.db import migrations, models
import django.utils.timezone
import infrastructure.encrypted_fields


class Migration(migrations.Migration):
    dependencies = [("client_profile", "0097_shiftslotassignment_booking_amendment")]

    operations = [
        migrations.CreateModel(
            name="GovIdDeletionJob",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key_digest", models.CharField(editable=False, max_length=64, unique=True)),
                ("source_model", models.CharField(max_length=40)),
                ("field_name", models.CharField(max_length=32)),
                ("storage_name", infrastructure.encrypted_fields.EncryptedTextField(editable=False)),
                ("next_attempt_at", models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
                ("attempts", models.PositiveIntegerField(default=0)),
            ],
        ),
    ]
