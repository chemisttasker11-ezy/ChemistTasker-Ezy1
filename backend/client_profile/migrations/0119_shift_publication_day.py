from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("client_profile", "0118_shift_reveal_interest_scope"),
    ]

    operations = [
        migrations.AddField(
            model_name="shift",
            name="public_published_at",
            field=models.DateTimeField(blank=True, editable=False, null=True),
        ),
        migrations.AddField(
            model_name="shift",
            name="public_published_pharmacy_id",
            field=models.PositiveBigIntegerField(blank=True, editable=False, null=True),
        ),
    ]
