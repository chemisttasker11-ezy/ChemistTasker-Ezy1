from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("client_profile", "0119_shift_publication_day"),
    ]

    operations = [
        migrations.AddField(
            model_name="shiftoffer",
            name="payment_due_at",
            field=models.DateTimeField(blank=True, db_index=True, editable=False, null=True),
        ),
    ]
