"""Allow a complete Unicode emoji sequence without rewriting historical reactions."""
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("chat", "0005_message_moderation"),
    ]

    operations = [
        migrations.AlterField(
            model_name="messagereaction",
            name="reaction",
            field=models.CharField(max_length=32),
        ),
    ]
