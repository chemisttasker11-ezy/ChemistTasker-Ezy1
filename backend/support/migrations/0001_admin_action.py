import uuid

from django.db import migrations, models
import django.utils.timezone


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            name="AdminAction",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("occurred_at", models.DateTimeField(db_index=True, default=django.utils.timezone.now, editable=False)),
                ("actor_reference", models.CharField(db_index=True, max_length=64)),
                ("actor_was_superuser", models.BooleanField(default=False)),
                ("operation", models.CharField(max_length=160)),
                ("target_type", models.CharField(blank=True, max_length=160)),
                ("target_reference", models.CharField(blank=True, db_index=True, max_length=160)),
                ("action_name", models.CharField(blank=True, max_length=160)),
                ("selected_count", models.PositiveIntegerField(default=0)),
                ("response_status", models.PositiveSmallIntegerField()),
            ],
            options={"ordering": ("-occurred_at", "-id"), "default_permissions": ("view",)},
        ),
    ]
